import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import {
  ARENA_HALF_L,
  ARENA_HALF_W,
  ARENA_HEIGHT,
  ARENA_OBSTACLES,
  BASE_FOV,
  BOT_RESPAWN_DELAY,
  BOT_SPAWN_POINTS,
  DIFFICULTIES,
  GRAVITY,
  MATCH_DURATION_SEC,
  PATROL_WAYPOINTS,
  PLAYER_EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_JUMP_SPEED,
  PLAYER_RADIUS,
  PLAYER_RESPAWN_DELAY,
  PLAYER_SPAWN,
  PLAYER_SPRINT_MULT,
  PLAYER_WALK_SPEED,
  SCORE_BOT_KILL_PLAYER,
  WEAPON_ORDER,
  WEAPONS,
} from './constants';
import { type BotRig, buildBotRig, buildWeaponViewmodels, type WeaponViewRig } from './models';
import {
  applyReload,
  computeMatchOutcome,
  computeWeaponSpread,
  createInitialWeaponSlots,
  cycleWeapon,
  evaluateShotDamage,
  hasLineOfSight,
  pickFarthestSpawn,
  rayIntersectsAABB,
  resolveHorizontalCollision,
  updateKillStreak,
} from './rules';
import {
  clampAimSensitivity,
  computeTargetPixelRatio,
  computeTouchAimDelta,
  detectLowEndMobile,
  detectTouchDevice,
  loadAimSensitivity,
  saveAimSensitivity,
} from './settings';
import { type ArenaTextureSet, createArenaTextures } from './textures';
import type {
  BotPolicy,
  Difficulty,
  GamePhase,
  HudCallout,
  HudState,
  MatchSnapshot,
  WeaponId,
  WeaponSlotState,
} from './types';

interface BotEntity {
  id: number;
  policy: BotPolicy;
  rig: BotRig;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  koTimer: number;
  respawnTimer: number;
  hitFlashTimer: number;
  walkPhase: number;
  waypointIdx: number;
  strafeDir: number;
  strafeTimer: number;
  alerted: boolean;
  telegraphTimer: number;
  fireCooldown: number;
  recoilKick: number;
}

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  color: THREE.Color;
  size: number;
}

interface TracerBeam {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

const BEST_SCORE_KEY = 'tactical-arena-bot-ops-best-v1';
const SPARK_POOL_SIZE = 96;
const TRACER_POOL_SIZE = 16;

// Reusable scratch math objects (zero allocations inside render loop)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _v3C = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _scaleV = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _up = new THREE.Vector3(0, 1, 0);
const _raycaster = new THREE.Raycaster();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class TacticalFpsEngine {
  private container: HTMLElement;
  private onHudUpdate: (state: HudState) => void;
  private onMatchStart?: () => void;
  private sound = new SoundEngine();

  private isSoftwareGl = false;
  private isTouchDevice = false;
  private isLowEndMobile = false;
  private aimSensitivity = 1.0;
  private renderer!: THREE.WebGLRenderer;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private textures!: ArenaTextureSet;
  private weaponRig!: WeaponViewRig;

  private botEntities: BotEntity[] = [];
  private botHitMeshes: THREE.Object3D[] = [];
  private obstacleMeshes: THREE.Mesh[] = [];

  // Particle & tracer pools
  private sparkInstanced!: THREE.InstancedMesh;
  private sparks: SparkParticle[] = [];
  private sparkCursor = 0;
  private tracers: TracerBeam[] = [];
  private tracerCursor = 0;

  // Frame loop state
  private frameId = 0;
  private disposed = false;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private hudEmitTimer = 0;

  // Game state
  private phase: GamePhase = 'title';
  private difficulty: Difficulty = 'normal';
  private timeRemaining = MATCH_DURATION_SEC;
  private score = 0;
  private botScore = 0;
  private bestScore = 0;
  private kills = 0;
  private deaths = 0;
  private headshots = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private snapshot: MatchSnapshot | null = null;

  // Kill streak & feedback
  private killStreak = 0;
  private lastKillTime = -999;
  private hitstopTimer = 0;
  private trauma = 0;
  private hitmarkerKind: 'none' | 'body' | 'head' = 'none';
  private hitmarkerTimer = 0;
  private damageFlash = 0;
  private damageAngle: number | null = null;
  private damageAngleTimer = 0;
  private callout: HudCallout | null = null;
  private calloutTimer = 0;
  private calloutSeq = 1;

  // Player kinematics
  private playerX = PLAYER_SPAWN.x;
  private playerY = PLAYER_SPAWN.y;
  private playerZ = PLAYER_SPAWN.z;
  private playerVx = 0;
  private playerVy = 0;
  private playerVz = 0;
  private playerYaw = 0;
  private playerPitch = 0;
  private playerHp = 100;
  private readonly playerMaxHp = 100;
  private playerAlive = true;
  private playerRespawnTimer = 0;
  private isGrounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private walkDist = 0;
  private footstepAccum = 0;

  // Weapon state
  private weaponId: WeaponId = 'rifle';
  private slots: WeaponSlotState[] = createInitialWeaponSlots();
  private fireCooldown = 0;
  private isReloading = false;
  private reloadTimer = 0;
  private recoilBloom = 0;
  private recoilPitchVisual = 0;
  private gunKickZ = 0;
  private gunKickRotX = 0;
  private meleeSwingTimer = 0;
  private muzzleFlashTimer = 0;
  private weaponSwapOffset = 0;
  private isAds = false;
  private currentFov = BASE_FOV;
  private mouseFireHeld = false;
  private mouseFireEdge = false;
  private isDraggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;

  // Input state
  private keys = new Set<string>();
  private pointerLocked = false;
  private lookSwayX = 0;
  private lookSwayY = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private touchFireHeld = false;
  private touchFireEdge = false;
  private lastTouchInputMs = -10000;

  constructor(
    container: HTMLElement,
    onHudUpdate: (state: HudState) => void,
    options?: { isTouch?: boolean; onMatchStart?: () => void },
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onMatchStart = options?.onMatchStart;
    this.isTouchDevice = options?.isTouch ?? detectTouchDevice();
    this.isLowEndMobile = detectLowEndMobile(this.isTouchDevice);
    this.aimSensitivity = loadAimSensitivity();

    try {
      const saved = window.localStorage.getItem(BEST_SCORE_KEY);
      if (saved) this.bestScore = Math.max(0, parseInt(saved, 10) || 0);
    } catch {
      this.bestScore = 0;
    }

    this.initScene();
    this.bindEvents();
    this.spawnBotsForDifficulty(this.difficulty);
    this.syncBodyState();
    this.emitHud();

    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private initScene() {
    this.isSoftwareGl = detectSoftwareWebGL();
    const useShadows = !this.isSoftwareGl && !this.isLowEndMobile;
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isLowEndMobile,
      powerPreference: this.isTouchDevice ? 'default' : 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      computeTargetPixelRatio(
        window.devicePixelRatio || 1,
        this.isSoftwareGl,
        this.isTouchDevice,
        this.isLowEndMobile,
      ),
    );
    this.renderer.shadowMap.enabled = useShadows;
    this.renderer.shadowMap.type = this.isTouchDevice
      ? THREE.PCFShadowMap
      : THREE.PCFSoftShadowMap;

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.setAttribute('data-testid', 'fps-canvas');
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcbd4df);
    this.scene.fog = new THREE.Fog(0xcbd4df, 28, 92);

    // Zero-dependency studio PBR reflections for brushed metals & bots
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(BASE_FOV, w / Math.max(1, h), 0.08, 130);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Weapon viewmodel rig attached directly to camera
    this.weaponRig = buildWeaponViewmodels();
    this.camera.add(this.weaponRig.container);

    // Lighting rig: warm overhead skylight key + cool industrial hemisphere fill + soft rim
    const hemi = new THREE.HemisphereLight(0xdce9fa, 0x626b77, 0.92);
    hemi.position.set(0, ARENA_HEIGHT, 0);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.55);
    keyLight.position.set(18, 28, 14);
    keyLight.castShadow = useShadows;
    const shadowSize = this.isTouchDevice ? 512 : 1024;
    keyLight.shadow.mapSize.width = shadowSize;
    keyLight.shadow.mapSize.height = shadowSize;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 85;
    keyLight.shadow.camera.left = -36;
    keyLight.shadow.camera.right = 36;
    keyLight.shadow.camera.top = 42;
    keyLight.shadow.camera.bottom = -42;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9bc4f0, 0.52);
    rimLight.position.set(-22, 16, -24);
    this.scene.add(rimLight);

    this.textures = createArenaTextures(this.renderer, this.isTouchDevice ? 4 : undefined);
    this.buildArena();
    this.initPools();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private buildArena() {
    // Ground floor
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.floorColor,
      bumpMap: this.textures.floorBump,
      bumpScale: 0.025,
      roughness: 0.78,
      metalness: 0.08,
    });
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA_HALF_W * 2, ARENA_HALF_L * 2),
      floorMat,
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Tactical floor lane markings (raised slightly + polygonOffset to avoid Z-fighting)
    const stripeMatBlue = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const stripeMatAmber = new THREE.MeshStandardMaterial({
      color: 0xd97724,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const stripeMatRed = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const midLine = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_HALF_W * 2 - 4, 0.32), stripeMatAmber);
    midLine.rotation.x = -Math.PI / 2;
    midLine.position.set(0, 0.02, 0);
    this.scene.add(midLine);

    const southPad = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.0, 28), stripeMatBlue);
    southPad.rotation.x = -Math.PI / 2;
    southPad.position.set(0, 0.022, 28.5);
    this.scene.add(southPad);

    const northPad = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.0, 28), stripeMatRed);
    northPad.rotation.x = -Math.PI / 2;
    northPad.position.set(0, 0.022, -28.5);
    this.scene.add(northPad);

    // Perimeter outer walls
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.wallColor,
      roughness: 0.85,
      metalness: 0.05,
    });
    const wallThick = 1.2;
    const makeWall = (x: number, z: number, w: number, d: number, rotY = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, ARENA_HEIGHT, d), wallMat);
      m.position.set(x, ARENA_HEIGHT * 0.5, z);
      m.rotation.y = rotY;
      m.receiveShadow = true;
      this.scene.add(m);
      this.obstacleMeshes.push(m);
    };
    makeWall(0, -ARENA_HALF_L - wallThick * 0.5, ARENA_HALF_W * 2 + wallThick * 2, wallThick);
    makeWall(0, ARENA_HALF_L + wallThick * 0.5, ARENA_HALF_W * 2 + wallThick * 2, wallThick);
    makeWall(-ARENA_HALF_W - wallThick * 0.5, 0, wallThick, ARENA_HALF_L * 2);
    makeWall(ARENA_HALF_W + wallThick * 0.5, 0, wallThick, ARENA_HALF_L * 2);

    // Roof perimeter rafters + skylight ceiling strips (industrial esports arena)
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.6 });
    const skylightMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xeef6ff,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    for (let z = -26; z <= 26; z += 13) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(ARENA_HALF_W * 2, 0.7, 0.9), trussMat);
      beam.position.set(0, ARENA_HEIGHT - 0.35, z);
      this.scene.add(beam);

      const lightBar = new THREE.Mesh(new THREE.BoxGeometry(26, 0.16, 1.2), skylightMat);
      lightBar.position.set(0, ARENA_HEIGHT - 0.08, z + 6.5);
      this.scene.add(lightBar);
    }
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA_HALF_W * 2, ARENA_HALF_L * 2),
      new THREE.MeshStandardMaterial({ color: 0xdbe4ef, roughness: 0.9 }),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = ARENA_HEIGHT + 0.05;
    this.scene.add(ceiling);

    // Tactical arena obstacles (containers, wooden crates, concrete cover, mid arch)
    const matMap = {
      concrete: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.concreteColor,
        roughness: 0.82,
        metalness: 0.08,
      }),
      crate: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.crateColor,
        bumpMap: this.textures.crateBump,
        bumpScale: 0.03,
        roughness: 0.86,
        metalness: 0.05,
      }),
      containerBlue: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.containerBlue,
        bumpMap: this.textures.containerBump,
        bumpScale: 0.05,
        roughness: 0.48,
        metalness: 0.58,
      }),
      containerOrange: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.containerOrange,
        bumpMap: this.textures.containerBump,
        bumpScale: 0.05,
        roughness: 0.48,
        metalness: 0.55,
      }),
      pillar: new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.62,
        metalness: 0.35,
      }),
      wall: new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.58,
        metalness: 0.4,
      }),
      platform: new THREE.MeshStandardMaterial({
        color: 0x64748b,
        roughness: 0.72,
        metalness: 0.25,
      }),
    };

    const trimAmber = new THREE.MeshStandardMaterial({ color: 0xe58e26, roughness: 0.45, metalness: 0.25 });

    for (const o of ARENA_OBSTACLES) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, o.d), matMap[o.kind]);
      mesh.position.set(o.x, o.y + o.h * 0.5, o.z);
      mesh.castShadow = !this.isSoftwareGl && !this.isLowEndMobile;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.obstacleMeshes.push(mesh);

      // Subtle architectural accent caps on mid pillars & arch
      if (o.kind === 'pillar') {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(o.w + 0.14, 0.22, o.d + 0.14), trimAmber);
        cap.position.set(o.x, 0.11, o.z);
        this.scene.add(cap);
      }
      if (o.id === 'mid_arch_beam') {
        const band = new THREE.Mesh(new THREE.BoxGeometry(o.w + 0.1, 0.18, o.d + 0.12), trimAmber);
        band.position.set(o.x, o.y + 0.25, o.z);
        this.scene.add(band);
      }
    }

    // Perimeter structural wall columns (instanced for crisp depth & low draw calls)
    const colGeo = new THREE.BoxGeometry(1.1, ARENA_HEIGHT, 0.8);
    const colMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65, metalness: 0.35 });
    const colPositions: Array<[number, number, number]> = [];
    for (let x = -22; x <= 22; x += 11) {
      colPositions.push([x, -ARENA_HALF_L + 0.35, 0]);
      colPositions.push([x, ARENA_HALF_L - 0.35, 0]);
    }
    for (let z = -26; z <= 26; z += 13) {
      colPositions.push([-ARENA_HALF_W + 0.35, z, Math.PI / 2]);
      colPositions.push([ARENA_HALF_W - 0.35, z, Math.PI / 2]);
    }
    const cols = new THREE.InstancedMesh(colGeo, colMat, colPositions.length);
    colPositions.forEach(([x, z, rotY], i) => {
      _euler.set(0, rotY, 0);
      _quatA.setFromEuler(_euler);
      _v3A.set(x, ARENA_HEIGHT * 0.5, z);
      _scaleV.set(1, 1, 1);
      _mat4.compose(_v3A, _quatA, _scaleV);
      cols.setMatrixAt(i, _mat4);
    });
    cols.instanceMatrix.needsUpdate = true;
    cols.computeBoundingSphere();
    this.scene.add(cols);
  }

  private initPools() {
    // Spark particle pool using a single InstancedMesh
    const sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_POOL_SIZE);
    this.sparkInstanced.frustumCulled = false;
    this.sparkInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.sparkInstanced);

    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.35,
        color: new THREE.Color(0xffd166),
        size: 1,
      });
      _mat4.makeScale(0, 0, 0);
      this.sparkInstanced.setMatrixAt(i, _mat4);
      this.sparkInstanced.setColorAt(i, new THREE.Color(0xffd166));
    }
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;

    // Tracer beam pool
    const tracerGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    tracerGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracers.push({ mesh, mat, life: 0, maxLife: 0.09 });
    }
  }

  private spawnSparks(pos: THREE.Vector3, count: number, hexColor: number, speed = 5.5) {
    for (let n = 0; n < count; n++) {
      const p = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % SPARK_POOL_SIZE;
      p.active = true;
      p.pos.copy(pos);
      p.vel.set(
        (Math.random() - 0.5) * 2 * speed,
        (Math.random() * 0.8 + 0.2) * speed,
        (Math.random() - 0.5) * 2 * speed,
      );
      p.life = 0;
      p.maxLife = 0.22 + Math.random() * 0.26;
      p.color.setHex(hexColor);
      p.size = 0.7 + Math.random() * 0.9;
    }
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, hexColor: number, thickness = 1) {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % TRACER_POOL_SIZE;
    const dist = from.distanceTo(to);
    if (dist < 0.05) return;
    t.mesh.position.copy(from).lerp(to, 0.5);
    t.mesh.lookAt(to);
    t.mesh.scale.set(thickness, thickness, dist);
    t.mat.color.setHex(hexColor);
    t.mat.opacity = 0.9;
    t.life = 0;
    t.maxLife = 0.085;
    t.mesh.visible = true;
  }

  private clearBots() {
    for (const bot of this.botEntities) {
      this.scene.remove(bot.rig.root);
      this.scene.remove(bot.rig.telegraphLine);
      bot.rig.armorMat.dispose();
      bot.rig.glowMat.dispose();
      bot.rig.telegraphMat.dispose();
    }
    this.botEntities = [];
    this.botHitMeshes = [];
  }

  private spawnBotsForDifficulty(diff: Difficulty) {
    this.clearBots();
    const cfg = DIFFICULTIES[diff];
    const policies: BotPolicy[] = ['flanker', 'marksman', 'aggressor'];

    for (let i = 0; i < cfg.botCount; i++) {
      const policy = policies[i % policies.length];
      const rig = buildBotRig(
        i,
        policy,
        this.textures.contactShadow,
        !this.isSoftwareGl && !this.isLowEndMobile,
      );
      const sp = BOT_SPAWN_POINTS[i % BOT_SPAWN_POINTS.length];
      rig.root.position.set(sp.x, 0, sp.z);
      this.scene.add(rig.root);
      this.scene.add(rig.telegraphLine);
      this.botHitMeshes.push(...rig.hitMeshes);

      this.botEntities.push({
        id: i,
        policy,
        rig,
        x: sp.x,
        y: 0,
        z: sp.z,
        yaw: 0,
        hp: cfg.botMaxHp,
        maxHp: cfg.botMaxHp,
        alive: true,
        koTimer: 0,
        respawnTimer: 0,
        hitFlashTimer: 0,
        walkPhase: Math.random() * Math.PI * 2,
        waypointIdx: i % PATROL_WAYPOINTS.length,
        strafeDir: i % 2 === 0 ? 1 : -1,
        strafeTimer: 1.4 + Math.random() * 1.4,
        alerted: false,
        telegraphTimer: 0,
        fireCooldown: 0.7 + Math.random() * 0.8,
        recoilKick: 0,
      });
    }
  }

  private resetPlayerPosition() {
    this.playerX = PLAYER_SPAWN.x;
    this.playerY = PLAYER_SPAWN.y;
    this.playerZ = PLAYER_SPAWN.z;
    this.playerVx = 0;
    this.playerVy = 0;
    this.playerVz = 0;
    this.playerYaw = 0; // face -Z toward center arena arch
    this.playerPitch = 0;
    this.playerHp = this.playerMaxHp;
    this.playerAlive = true;
    this.playerRespawnTimer = 0;
    this.isGrounded = true;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.damageFlash = 0;
    this.damageAngle = null;
    this.recoilBloom = 0;
    this.recoilPitchVisual = 0;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.isAds = false;
  }

  private showCallout(text: string, tone: HudCallout['tone'], subtext?: string, duration = 1.45) {
    this.callout = { id: this.calloutSeq++, text, subtext, tone };
    this.calloutTimer = duration;
  }

  // ---- Public API called by React UI ----

  private clearTouchInputs() {
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchFireHeld = false;
    this.touchFireEdge = false;
  }

  public setTouchDevice(isTouch: boolean) {
    this.isTouchDevice = isTouch;
    this.isLowEndMobile = detectLowEndMobile(isTouch);
    this.renderer.setPixelRatio(
      computeTargetPixelRatio(
        window.devicePixelRatio || 1,
        this.isSoftwareGl,
        this.isTouchDevice,
        this.isLowEndMobile,
      ),
    );
    if (!isTouch) {
      this.clearTouchInputs();
    }
  }

  public setAimSensitivity(value: number) {
    this.aimSensitivity = clampAimSensitivity(value);
    saveAimSensitivity(this.aimSensitivity);
    this.emitHud();
  }

  public setTouchMove(x: number, y: number, sprint: boolean) {
    this.lastTouchInputMs = performance.now();
    this.touchMoveX = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
    this.touchMoveY = Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0));
    this.touchSprint = Boolean(sprint);
  }

  public applyTouchLook(dx: number, dy: number) {
    if (this.phase !== 'playing') return;
    this.lastTouchInputMs = performance.now();
    const { yawDelta, pitchDelta } = computeTouchAimDelta(
      dx,
      dy,
      this.aimSensitivity,
      this.isAds,
    );
    this.playerYaw += yawDelta;
    this.playerPitch = Math.max(-1.42, Math.min(1.42, this.playerPitch + pitchDelta));
    this.lookSwayX = THREE.MathUtils.clamp(this.lookSwayX - dx * 0.0005, -0.055, 0.055);
    this.lookSwayY = THREE.MathUtils.clamp(this.lookSwayY + dy * 0.0005, -0.04, 0.04);
  }

  public setTouchFire(held: boolean) {
    this.lastTouchInputMs = performance.now();
    if (held) {
      this.sound.unlock();
      if (!this.touchFireHeld) {
        this.touchFireEdge = true;
      }
    }
    this.touchFireHeld = held;
  }

  public triggerTouchJump() {
    if (this.phase !== 'playing') return;
    this.lastTouchInputMs = performance.now();
    this.sound.unlock();
    this.jumpBufferTimer = 0.14;
  }

  public toggleTouchAds() {
    if (this.phase !== 'playing') return;
    this.lastTouchInputMs = performance.now();
    this.sound.unlock();
    if (WEAPONS[this.weaponId].melee || this.isReloading) {
      this.isAds = false;
    } else {
      this.isAds = !this.isAds;
    }
    this.emitHud();
  }

  public setDifficulty(diff: Difficulty) {
    this.difficulty = diff;
    if (this.phase === 'title') {
      this.spawnBotsForDifficulty(diff);
    }
    this.emitHud();
  }

  public startMatch(diff?: Difficulty) {
    if (diff) this.difficulty = diff;
    this.sound.unlock();
    this.keys.clear();
    this.clearTouchInputs();
    this.mouseFireHeld = false;
    this.mouseFireEdge = false;
    this.isDraggingLook = false;

    this.phase = 'playing';
    this.timeRemaining = MATCH_DURATION_SEC;
    this.score = 0;
    this.botScore = 0;
    this.kills = 0;
    this.deaths = 0;
    this.headshots = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.killStreak = 0;
    this.lastKillTime = -999;
    this.snapshot = null;
    this.hitstopTimer = 0;
    this.trauma = 0;
    this.hitmarkerKind = 'none';
    this.hitmarkerTimer = 0;
    this.slots = createInitialWeaponSlots();
    this.weaponId = 'rifle';
    this.updateWeaponVisibility();
    this.resetPlayerPosition();
    this.spawnBotsForDifficulty(this.difficulty);

    this.sound.playMatchStart();
    this.showCallout('PERTANDINGAN DIMULAI', 'info', '3 Menit Team Deathmatch', 1.6);
    this.syncBodyState();
    this.emitHud();
    this.onMatchStart?.();

    // Request pointer lock on desktop user gesture only (never on touch devices)
    if (!this.isTouchDevice) {
      this.requestPointerLockSafe();
    }
  }

  public resumeMatch() {
    if (this.phase !== 'paused') return;
    this.sound.unlock();
    this.keys.clear();
    this.clearTouchInputs();
    this.mouseFireHeld = false;
    this.phase = 'playing';
    this.syncBodyState();
    this.emitHud();
    if (!this.isTouchDevice) {
      this.requestPointerLockSafe();
    }
  }

  public pauseMatch() {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.keys.clear();
    this.clearTouchInputs();
    this.mouseFireHeld = false;
    this.isAds = false;
    this.exitPointerLockSafe();
    this.syncBodyState();
    this.emitHud();
  }

  public returnToTitle() {
    this.phase = 'title';
    this.keys.clear();
    this.clearTouchInputs();
    this.mouseFireHeld = false;
    this.isAds = false;
    this.exitPointerLockSafe();
    this.resetPlayerPosition();
    this.spawnBotsForDifficulty(this.difficulty);
    this.syncBodyState();
    this.emitHud();
  }

  public toggleMute() {
    this.sound.unlock();
    this.sound.setMuted(!this.sound.isMuted());
    this.emitHud();
  }

  public selectWeapon(id: WeaponId) {
    if (this.phase !== 'playing') return;
    if (this.weaponId === id) return;
    this.weaponId = id;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.isAds = false;
    this.weaponSwapOffset = 0.22;
    this.recoilBloom = 0;
    this.updateWeaponVisibility();
    this.emitHud();
  }

  public requestReload() {
    if (this.phase !== 'playing' || !this.playerAlive) return;
    const spec = WEAPONS[this.weaponId];
    if (spec.melee || this.isReloading) return;
    const slot = this.getCurrentSlot();
    if (slot.ammo >= spec.magSize || slot.reserve <= 0) return;
    this.isReloading = true;
    this.reloadTimer = spec.reloadTime;
    this.isAds = false;
    this.sound.playReloadStart();
    this.emitHud();
  }

  public requestPointerLockSafe() {
    try {
      const el = this.renderer.domElement;
      if (el && el.requestPointerLock) {
        const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
    } catch {
      // Headless / sandboxed frames may disallow pointer lock
    }
  }

  private exitPointerLockSafe() {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  private syncBodyState() {
    document.body.dataset.state = this.phase;
  }

  private getCurrentSlot(): WeaponSlotState {
    return this.slots.find((s) => s.id === this.weaponId) || this.slots[0];
  }

  private updateWeaponVisibility() {
    for (const id of WEAPON_ORDER) {
      this.weaponRig.models[id].visible = id === this.weaponId;
    }
  }

  // ---- Input event wiring ----

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }

    const code = e.code;

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this.startMatch(this.difficulty);
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.phase === 'playing') {
        e.preventDefault();
        this.pauseMatch();
      } else if (this.phase === 'paused' && code === 'KeyP') {
        e.preventDefault();
        this.resumeMatch();
      }
      return;
    }

    if (this.phase !== 'playing') return;

    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      e.preventDefault();
    }

    this.keys.add(code);

    if (code === 'Space') this.jumpBufferTimer = 0.14;
    if (code === 'Digit1') this.selectWeapon('rifle');
    if (code === 'Digit2') this.selectWeapon('pistol');
    if (code === 'Digit3') this.selectWeapon('baton');
    if (code === 'KeyR') this.requestReload();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === 'Space' && this.playerVy > 3.2) {
      this.playerVy *= 0.55; // variable jump cut
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.phase !== 'playing') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button') || target?.closest('[data-touch-control="true"]')) return;
    if (this.isTouchDevice && performance.now() - this.lastTouchInputMs < 700) return;

    this.sound.unlock();
    if (!this.isTouchDevice && !this.pointerLocked) {
      this.requestPointerLockSafe();
    }

    if (e.button === 0) {
      this.mouseFireHeld = true;
      this.mouseFireEdge = true;
    } else if (e.button === 2) {
      this.isAds = !WEAPONS[this.weaponId].melee && !this.isReloading;
      this.emitHud();
    } else if (e.button === 1) {
      this.isDraggingLook = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.mouseFireHeld = false;
    } else if (e.button === 2) {
      this.isAds = false;
      this.emitHud();
    } else if (e.button === 1) {
      this.isDraggingLook = false;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.phase !== 'playing') return;
    if (this.pointerLocked) {
      const sens = (this.isAds ? 0.00145 : 0.0023) * this.aimSensitivity;
      this.playerYaw -= e.movementX * sens;
      this.playerPitch = Math.max(-1.42, Math.min(1.42, this.playerPitch - e.movementY * sens));
      this.lookSwayX = THREE.MathUtils.clamp(this.lookSwayX - e.movementX * 0.00045, -0.055, 0.055);
      this.lookSwayY = THREE.MathUtils.clamp(this.lookSwayY + e.movementY * 0.00045, -0.04, 0.04);
    } else if (this.isDraggingLook) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.playerYaw -= dx * 0.004;
      this.playerPitch = Math.max(-1.42, Math.min(1.42, this.playerPitch - dy * 0.004));
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (this.phase !== 'playing') return;
    if (Math.abs(e.deltaY) < 4) return;
    this.selectWeapon(cycleWeapon(this.weaponId, e.deltaY > 0 ? 1 : -1));
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.phase === 'playing') e.preventDefault();
  };

  private onPointerLockChange = () => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    this.pointerLocked = locked;
    this.emitHud();
  };

  private onWindowBlur = () => {
    this.keys.clear();
    this.clearTouchInputs();
    this.mouseFireHeld = false;
    this.isAds = false;
    this.isDraggingLook = false;
  };

  private onVisibilityChange = () => {
    if (document.hidden) {
      this.onWindowBlur();
      if (this.isTouchDevice && this.phase === 'playing') {
        this.pauseMatch();
      }
    }
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(
      computeTargetPixelRatio(
        window.devicePixelRatio || 1,
        this.isSoftwareGl,
        this.isTouchDevice,
        this.isLowEndMobile,
      ),
    );
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu);
  }

  private unbindEvents() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
  }

  // ---- Main Simulation Loop ----

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        this.frameId = window.setTimeout(this.tick, 80);
        return;
      }
      const poll = () => {
        if (this.disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 6);
        } else {
          gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 6);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = () => {
    if (this.disposed) return;
    const nowMs = performance.now();
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    if (document.hidden) {
      this.scheduleNextFrame();
      return;
    }
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsedSec += dt;

    if (this.phase === 'title') {
      this.updateTitleFlyover(dt);
      this.updateBotsAmbient(dt);
      this.updateParticlesAndTracers(dt);
    } else if (this.phase === 'playing') {
      this.updateFeedbackTimers(dt);
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.updateMatchTimer(dt);
        this.updatePlayer(dt);
        this.updateWeapon(dt);
        this.updateBotsCombat(dt);
        this.updateParticlesAndTracers(dt);
      }
      this.updateCameraAndViewmodel(dt);

      this.hudEmitTimer += dt;
      if (this.hudEmitTimer >= 0.085) {
        this.hudEmitTimer = 0;
        this.emitHud();
      }
    } else {
      // Paused or gameover: keep subtle visual idle alive
      this.updateParticlesAndTracers(dt * 0.25);
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  };

  private updateTitleFlyover(dt: number) {
    // Sweeping panoramic orbit highlighting the central arch, containers, crates & patrolling bots
    const t = this.elapsedSec * 0.16;
    const camX = Math.sin(t) * 19.5;
    const camZ = Math.cos(t) * 23.5;
    const camY = 6.2 + Math.sin(t * 2.0) * 1.1;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, 1.8, -1.5);
    this.weaponRig.container.visible = false;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, 64, 4, dt);
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
  }

  private updateBotsAmbient(dt: number) {
    for (const bot of this.botEntities) {
      this.moveBotAlongPatrol(bot, dt, 3.0);
      bot.rig.hpBarGroup.lookAt(this.camera.position);
      bot.rig.telegraphMat.opacity = 0;
      bot.rig.root.position.set(bot.x, bot.y, bot.z);
      bot.rig.root.rotation.y = bot.yaw;
      this.animateBotLimbs(bot, dt, true);
    }
  }

  private updateFeedbackTimers(dt: number) {
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.hitmarkerKind = 'none';
    }
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 2.6);
    if (this.damageAngleTimer > 0) {
      this.damageAngleTimer -= dt;
      if (this.damageAngleTimer <= 0) this.damageAngle = null;
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) {
        this.callout = null;
        this.emitHud();
      }
    }
    if (this.trauma > 0) this.trauma = Math.max(0, this.trauma - dt * 2.8);
  }

  private updateMatchTimer(dt: number) {
    this.timeRemaining -= dt;
    if (this.timeRemaining <= 0) {
      this.timeRemaining = 0;
      this.finishMatch();
    }
  }

  private finishMatch() {
    this.phase = 'gameover';
    this.keys.clear();
    this.clearTouchInputs();
    this.mouseFireHeld = false;
    this.isAds = false;
    this.exitPointerLockSafe();

    const outcome = computeMatchOutcome(this.score, this.botScore);
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        window.localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
      } catch {
        // Ignore storage quota issues
      }
    }
    this.snapshot = {
      outcome,
      difficulty: this.difficulty,
      playerScore: this.score,
      botScore: this.botScore,
      bestScore: this.bestScore,
      kills: this.kills,
      deaths: this.deaths,
      headshots: this.headshots,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      durationSec: MATCH_DURATION_SEC,
    };

    this.sound.playMatchEnd(outcome === 'victory' || outcome === 'draw');
    this.syncBodyState();
    this.emitHud();
  }

  private updatePlayer(dt: number) {
    if (!this.playerAlive) {
      this.playerRespawnTimer -= dt;
      if (this.playerRespawnTimer <= 0) {
        // Pick farthest safe spawn away from nearest alive bot
        const aliveBots = this.botEntities.filter((b) => b.alive);
        const threat = aliveBots.length > 0 ? aliveBots[0] : { x: 0, y: 0, z: -28 };
        const sp = pickFarthestSpawn(BOT_SPAWN_POINTS, threat, 16);
        this.playerX = sp.x;
        this.playerY = 0;
        this.playerZ = sp.z;
        this.playerHp = this.playerMaxHp;
        this.playerAlive = true;
        this.playerVy = 0;
        this.showCallout('KEMBALI KE ARENA', 'info', undefined, 1.0);
        this.emitHud();
      }
      return;
    }

    // Keyboard look fallback (arrow keys) for trackpad / accessibility / automated testing
    const turnSpeed = 2.0;
    if (this.keys.has('ArrowLeft')) this.playerYaw += turnSpeed * dt;
    if (this.keys.has('ArrowRight')) this.playerYaw -= turnSpeed * dt;
    if (this.keys.has('ArrowUp')) this.playerPitch = Math.min(1.42, this.playerPitch + 1.3 * dt);
    if (this.keys.has('ArrowDown')) this.playerPitch = Math.max(-1.42, this.playerPitch - 1.3 * dt);

    const kbForward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const kbRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const forwardInput = Math.max(-1, Math.min(1, kbForward + this.touchMoveY));
    const rightInput = Math.max(-1, Math.min(1, kbRight + this.touchMoveX));
    const isMovingInput = Math.hypot(forwardInput, rightInput) > 0.05;

    const spec = WEAPONS[this.weaponId];
    const wantsSprint =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint) &&
      forwardInput > 0.3 &&
      !this.isAds &&
      !this.isReloading;
    const speed = PLAYER_WALK_SPEED * spec.moveSpeedMult * (wantsSprint ? PLAYER_SPRINT_MULT : this.isAds ? 0.64 : 1);

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    let targetVx = -sinY * forwardInput + cosY * rightInput;
    let targetVz = -cosY * forwardInput - sinY * rightInput;
    const inputLen = Math.hypot(targetVx, targetVz);
    if (inputLen > 1) {
      targetVx = (targetVx / inputLen) * speed;
      targetVz = (targetVz / inputLen) * speed;
    } else if (inputLen > 0) {
      targetVx *= speed;
      targetVz *= speed;
    }

    const accel = this.isGrounded ? 15 : 5;
    this.playerVx = THREE.MathUtils.damp(this.playerVx, targetVx, accel, dt);
    this.playerVz = THREE.MathUtils.damp(this.playerVz, targetVz, accel, dt);

    // Coyote time & buffered jump
    if (this.isGrounded) this.coyoteTimer = 0.1;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer -= dt;
      if (this.coyoteTimer > 0) {
        this.playerVy = PLAYER_JUMP_SPEED;
        this.isGrounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
      }
    }

    // Gravity
    this.playerVy -= GRAVITY * dt;
    this.playerY += this.playerVy * dt;
    if (this.playerY <= 0) {
      this.playerY = 0;
      this.playerVy = 0;
      this.isGrounded = true;
    } else {
      this.isGrounded = false;
    }

    const nextX = this.playerX + this.playerVx * dt;
    const nextZ = this.playerZ + this.playerVz * dt;
    const resolved = resolveHorizontalCollision(
      nextX,
      this.playerY,
      nextZ,
      PLAYER_RADIUS,
      PLAYER_HEIGHT,
      ARENA_OBSTACLES,
    );
    const stepDist = Math.hypot(resolved.x - this.playerX, resolved.z - this.playerZ);
    this.playerX = resolved.x;
    this.playerZ = resolved.z;

    if (this.isGrounded && isMovingInput && stepDist > 0.005) {
      this.walkDist += stepDist;
      this.footstepAccum += stepDist;
      const stride = wantsSprint ? 2.15 : 2.55;
      if (this.footstepAccum >= stride) {
        this.footstepAccum = 0;
        this.sound.playFootstep(wantsSprint);
      }
    }
  }

  private updateWeapon(dt: number) {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.recoilBloom = Math.max(0, this.recoilBloom - dt * 0.085);
    this.recoilPitchVisual = THREE.MathUtils.damp(this.recoilPitchVisual, 0, 12, dt);
    this.gunKickZ = THREE.MathUtils.damp(this.gunKickZ, 0, 16, dt);
    this.gunKickRotX = THREE.MathUtils.damp(this.gunKickRotX, 0, 14, dt);
    this.weaponSwapOffset = THREE.MathUtils.damp(this.weaponSwapOffset, 0, 12, dt);
    if (this.meleeSwingTimer > 0) this.meleeSwingTimer = Math.max(0, this.meleeSwingTimer - dt);

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.weaponRig.muzzleFlashMesh.visible = false;
        this.weaponRig.muzzleFlashLight.intensity = 0;
      }
    }

    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const spec = WEAPONS[this.weaponId];
        const slot = this.getCurrentSlot();
        const res = applyReload(slot.ammo, slot.reserve, spec.magSize);
        slot.ammo = res.ammo;
        slot.reserve = res.reserve;
        this.isReloading = false;
        this.sound.playReloadEnd();
        this.emitHud();
      }
    }

    if (this.playerAlive && !this.isReloading) {
      const spec = WEAPONS[this.weaponId];
      const fireHeld = this.mouseFireHeld || this.touchFireHeld;
      const fireEdge = this.mouseFireEdge || this.touchFireEdge;
      const trigger = spec.auto ? fireHeld : fireEdge;
      if (trigger && this.fireCooldown <= 0) {
        this.fireCurrentWeapon();
      }
    }
    this.mouseFireEdge = false;
    this.touchFireEdge = false;
  }

  private fireCurrentWeapon() {
    const spec = WEAPONS[this.weaponId];
    const slot = this.getCurrentSlot();

    if (spec.melee) {
      this.fireCooldown = 1 / spec.fireRate;
      this.meleeSwingTimer = 0.28;
      this.sound.playBatonSwing();
      this.performMeleeHit();
      return;
    }

    if (slot.ammo <= 0) {
      this.sound.playEmptyClick();
      this.fireCooldown = 0.28;
      if (slot.reserve > 0) this.requestReload();
      return;
    }

    slot.ammo -= 1;
    this.shotsFired += 1;
    this.fireCooldown = 1 / spec.fireRate;

    if (this.weaponId === 'rifle') this.sound.playRifleShot();
    else this.sound.playPistolShot();

    // Recoil & muzzle flash
    this.gunKickZ = this.weaponId === 'rifle' ? 0.068 : 0.055;
    this.gunKickRotX = this.weaponId === 'rifle' ? 0.095 : 0.14;
    this.recoilPitchVisual += spec.recoilKick;
    this.playerPitch = Math.min(1.42, this.playerPitch + spec.recoilKick * 0.42);
    this.trauma = Math.min(0.45, this.trauma + (this.weaponId === 'pistol' ? 0.16 : 0.1));

    const muzzleObj = this.weaponRig.muzzlePoints[this.weaponId];
    this.weaponRig.container.updateMatrixWorld(true);
    muzzleObj.getWorldPosition(_v3A);
    this.weaponRig.muzzleFlashMesh.position.copy(this.weaponRig.container.worldToLocal(_v3B.copy(_v3A)));
    this.weaponRig.muzzleFlashMesh.position.z -= 0.04;
    this.weaponRig.muzzleFlashMesh.rotation.z = Math.random() * Math.PI;
    this.weaponRig.muzzleFlashMesh.scale.setScalar(this.weaponId === 'rifle' ? 1.05 : 0.8);
    this.weaponRig.muzzleFlashMesh.visible = true;
    this.weaponRig.muzzleFlashLight.position.copy(this.weaponRig.muzzleFlashMesh.position);
    this.weaponRig.muzzleFlashLight.intensity = 2.6;
    this.muzzleFlashTimer = 0.045;

    // Compute dynamic spread
    const speedHoriz = Math.hypot(this.playerVx, this.playerVz);
    const isMoving = speedHoriz > 1.2;
    const isSprinting =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint) &&
      isMoving &&
      !this.isAds;
    const spread = computeWeaponSpread(this.weaponId, {
      isMoving,
      isSprinting,
      isAirborne: !this.isGrounded,
      isAds: this.isAds,
      recoilBloom: this.recoilBloom,
    });
    this.recoilBloom = Math.min(0.065, this.recoilBloom + spec.recoilSpread);

    const aimX = (Math.random() - 0.5) * 2 * spread;
    const aimY = (Math.random() - 0.5) * 2 * spread;

    // Sync camera world matrix before raycast
    this.camera.updateMatrixWorld(true);
    _raycaster.setFromCamera(new THREE.Vector2(aimX, aimY), this.camera);
    _raycaster.far = spec.range;

    const wallHits = _raycaster.intersectObjects(this.obstacleMeshes, false);
    const maxBotDist = wallHits.length > 0 ? wallHits[0].distance : spec.range;

    const aliveBotHitMeshes = this.botHitMeshes.filter((m) => {
      const b = this.botEntities[m.userData.botId];
      return b && b.alive;
    });
    const botHits = _raycaster.intersectObjects(aliveBotHitMeshes, false);

    // Tracer origin from weapon muzzle in world space
    muzzleObj.getWorldPosition(_v3A);

    if (botHits.length > 0 && botHits[0].distance < maxBotDist) {
      const hit = botHits[0];
      const bot = this.botEntities[hit.object.userData.botId];
      const isHead = hit.object.userData.hitbox === 'head';
      this.spawnTracer(_v3A, hit.point, isHead ? 0xfbbf24 : 0x38bdf8, isHead ? 1.25 : 0.9);
      this.applyHitToBot(bot, isHead, hit.point);
    } else if (wallHits.length > 0) {
      const hit = wallHits[0];
      this.spawnTracer(_v3A, hit.point, 0x7dd3fc, 0.75);
      this.spawnSparks(hit.point, 5, 0xfde68a, 4.0);
    } else {
      _v3B.copy(_raycaster.ray.origin).addScaledVector(_raycaster.ray.direction, spec.range * 0.75);
      this.spawnTracer(_v3A, _v3B, 0x7dd3fc, 0.7);
    }

    if (slot.ammo === 0 && slot.reserve > 0) {
      this.requestReload();
    } else {
      this.emitHud();
    }
  }

  private performMeleeHit() {
    const spec = WEAPONS.baton;
    this.camera.updateMatrixWorld(true);
    _raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    _raycaster.far = spec.range;

    const aliveMeshes = this.botHitMeshes.filter((m) => {
      const b = this.botEntities[m.userData.botId];
      return b && b.alive;
    });
    const hits = _raycaster.intersectObjects(aliveMeshes, false);
    if (hits.length > 0) {
      const hit = hits[0];
      const bot = this.botEntities[hit.object.userData.botId];
      const isHead = hit.object.userData.hitbox === 'head';
      this.shotsFired += 1;
      this.applyHitToBot(bot, isHead, hit.point);
      this.trauma = Math.min(0.55, this.trauma + 0.25);
    }
  }

  private applyHitToBot(bot: BotEntity, isHead: boolean, point: THREE.Vector3) {
    if (!bot.alive) return;
    this.shotsHit += 1;
    const { damage, killScore } = evaluateShotDamage(this.weaponId, isHead);
    bot.hp -= damage;
    bot.hitFlashTimer = 0.085;
    bot.alerted = true;
    bot.recoilKick = isHead ? 0.42 : 0.22;

    this.hitmarkerKind = isHead ? 'head' : 'body';
    this.hitmarkerTimer = isHead ? 0.22 : 0.14;
    this.sound.playHit(isHead);

    // Energy spark burst scaled by headshot vs body
    this.spawnSparks(point, isHead ? 16 : 8, isHead ? 0xfbbf24 : 0xff5533, isHead ? 7.5 : 5.0);

    if (bot.hp <= 0) {
      bot.hp = 0;
      bot.alive = false;
      bot.koTimer = 0.42;
      bot.respawnTimer = BOT_RESPAWN_DELAY;
      bot.telegraphTimer = 0;
      bot.rig.telegraphMat.opacity = 0;

      this.kills += 1;
      this.score += killScore;
      if (isHead) this.headshots += 1;

      const streakRes = updateKillStreak(this.killStreak, this.lastKillTime, this.elapsedSec);
      this.killStreak = streakRes.streak;
      this.lastKillTime = this.elapsedSec;

      this.sound.playKillConfirm(this.killStreak);
      this.hitstopTimer = isHead ? 0.048 : 0.028;
      this.spawnSparks(_v3C.set(bot.x, 1.35, bot.z), 20, 0xff6b35, 8.2);

      if (streakRes.label) {
        this.showCallout(streakRes.label, 'streak', isHead ? 'HEADSHOT! +100' : `+${killScore} Poin`, 1.75);
      } else if (isHead) {
        this.showCallout('HEADSHOT!', 'headshot', 'CRITICAL +100', 1.35);
      } else {
        this.showCallout('TARGET ELIMINATED', 'kill', `+${killScore} Poin`, 1.0);
      }
      this.emitHud();
    } else if (isHead) {
      this.showCallout('HEADSHOT!', 'headshot', 'CRITICAL HIT', 0.75);
    }
  }

  private updateBotsCombat(dt: number) {
    const cfg = DIFFICULTIES[this.difficulty];
    let activeAttackers = this.botEntities.filter((b) => b.alive && b.telegraphTimer > 0).length;
    const maxConcurrentAttackers = this.difficulty === 'hard' ? 4 : this.difficulty === 'normal' ? 3 : 2;

    const playerEye = _v3A.set(this.playerX, this.playerY + 1.35, this.playerZ);

    for (const bot of this.botEntities) {
      if (!bot.alive) {
        if (bot.koTimer > 0) {
          bot.koTimer -= dt;
          const p = 1 - Math.max(0, bot.koTimer / 0.42);
          bot.rig.bodyPivot.rotation.x = -p * (Math.PI * 0.48);
          bot.rig.root.position.y = Math.max(-0.25, -p * 0.25);
          bot.rig.hpBarGroup.visible = false;
        } else {
          bot.rig.root.visible = false;
        }

        bot.respawnTimer -= dt;
        if (bot.respawnTimer <= 0) {
          const sp = pickFarthestSpawn(BOT_SPAWN_POINTS, { x: this.playerX, y: 0, z: this.playerZ }, 16);
          bot.x = sp.x;
          bot.y = 0;
          bot.z = sp.z;
          bot.hp = cfg.botMaxHp;
          bot.maxHp = cfg.botMaxHp;
          bot.alive = true;
          bot.koTimer = 0;
          bot.telegraphTimer = 0;
          bot.alerted = false;
          bot.fireCooldown = 0.9;
          bot.rig.bodyPivot.rotation.x = 0;
          bot.rig.root.position.set(bot.x, 0, bot.z);
          bot.rig.root.visible = true;
          bot.rig.hpBarGroup.visible = true;
          bot.rig.hpBarFill.scale.x = 1;
        }
        continue;
      }

      // Hit flash decay
      if (bot.hitFlashTimer > 0) {
        bot.hitFlashTimer -= dt;
        bot.rig.armorMat.emissive.setHex(bot.hitFlashTimer > 0 ? 0xffffff : 0x000000);
        bot.rig.armorMat.emissiveIntensity = bot.hitFlashTimer > 0 ? 1.4 : 0;
      }
      bot.recoilKick = THREE.MathUtils.damp(bot.recoilKick, 0, 12, dt);
      bot.fireCooldown = Math.max(0, bot.fireCooldown - dt);

      const botEye = _v3B.set(bot.x, 1.65, bot.z);
      const distToPlayer = Math.hypot(this.playerX - bot.x, this.playerZ - bot.z);
      const canSee =
        this.playerAlive &&
        distToPlayer <= cfg.botDetectRange &&
        hasLineOfSight(botEye, playerEye, ARENA_OBSTACLES);

      bot.alerted = canSee;

      if (canSee) {
        // Face player smoothly
        const desiredYaw = Math.atan2(this.playerX - bot.x, this.playerZ - bot.z);
        let diff = desiredYaw - bot.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        bot.yaw += diff * Math.min(1, dt * 8.5);

        // Policy-specific movement when engaging player
        bot.strafeTimer -= dt;
        if (bot.strafeTimer <= 0) {
          bot.strafeTimer = 1.1 + Math.random() * 1.4;
          bot.strafeDir *= -1;
        }
        const fwdX = Math.sin(bot.yaw);
        const fwdZ = Math.cos(bot.yaw);
        const rightX = Math.cos(bot.yaw);
        const rightZ = -Math.sin(bot.yaw);

        let moveX = 0;
        let moveZ = 0;
        if (bot.policy === 'aggressor') {
          if (distToPlayer > 7.5) {
            moveX += fwdX;
            moveZ += fwdZ;
          }
          moveX += rightX * bot.strafeDir * 0.55;
          moveZ += rightZ * bot.strafeDir * 0.55;
        } else if (bot.policy === 'marksman') {
          if (distToPlayer < 13) {
            moveX -= fwdX * 0.6;
            moveZ -= fwdZ * 0.6;
          }
          moveX += rightX * bot.strafeDir * 0.85;
          moveZ += rightZ * bot.strafeDir * 0.85;
        } else {
          // Flanker: arcs sideways around cover
          moveX += rightX * bot.strafeDir * 1.0 + fwdX * 0.35;
          moveZ += rightZ * bot.strafeDir * 1.0 + fwdZ * 0.35;
        }
        const len = Math.hypot(moveX, moveZ);
        if (len > 0.01) {
          const speed = cfg.botSpeed * (bot.telegraphTimer > 0 ? 0.55 : 0.9);
          const next = resolveHorizontalCollision(
            bot.x + (moveX / len) * speed * dt,
            0,
            bot.z + (moveZ / len) * speed * dt,
            0.55,
            2.0,
            ARENA_OBSTACLES,
          );
          bot.x = next.x;
          bot.z = next.z;
        }

        // Telegraph laser sight -> shoot
        if (bot.telegraphTimer > 0) {
          bot.telegraphTimer -= dt;
          bot.rig.muzzlePoint.getWorldPosition(_v3C);
          const posAttr = bot.rig.telegraphLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          posAttr.setXYZ(0, _v3C.x, _v3C.y, _v3C.z);
          posAttr.setXYZ(1, this.playerX, this.playerY + 1.32, this.playerZ);
          posAttr.needsUpdate = true;
          bot.rig.telegraphMat.opacity = 0.25 + (1 - Math.max(0, bot.telegraphTimer / cfg.botReactionTime)) * 0.65;

          if (bot.telegraphTimer <= 0) {
            bot.rig.telegraphMat.opacity = 0;
            this.fireBotLaser(bot, cfg.botDamage, cfg.botAccuracy);
            bot.fireCooldown = cfg.botFireInterval * (0.85 + Math.random() * 0.35);
          }
        } else if (bot.fireCooldown <= 0 && activeAttackers < maxConcurrentAttackers) {
          bot.telegraphTimer = cfg.botReactionTime;
          activeAttackers += 1;
          this.sound.playBotTelegraph();
        }
      } else {
        bot.telegraphTimer = 0;
        bot.rig.telegraphMat.opacity = 0;
        this.moveBotAlongPatrol(bot, dt, cfg.botSpeed * 0.88);
      }

      // Apply visual transforms & HP bar
      bot.rig.root.position.set(bot.x, 0, bot.z);
      bot.rig.root.rotation.y = bot.yaw;
      bot.rig.hpBarFill.scale.x = Math.max(0.001, bot.hp / bot.maxHp);
      bot.rig.hpBarGroup.lookAt(this.camera.position);
      this.animateBotLimbs(bot, dt, true);
    }
  }

  private moveBotAlongPatrol(bot: BotEntity, dt: number, speed: number) {
    const wp = PATROL_WAYPOINTS[bot.waypointIdx];
    const dx = wp.x - bot.x;
    const dz = wp.z - bot.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) {
      bot.waypointIdx = (bot.waypointIdx + 1 + Math.floor(Math.random() * 3)) % PATROL_WAYPOINTS.length;
      return;
    }
    const desiredYaw = Math.atan2(dx, dz);
    let diff = desiredYaw - bot.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    bot.yaw += diff * Math.min(1, dt * 5.0);

    const nx = bot.x + (dx / dist) * speed * dt;
    const nz = bot.z + (dz / dist) * speed * dt;
    const res = resolveHorizontalCollision(nx, 0, nz, 0.55, 2.0, ARENA_OBSTACLES);
    const moved = Math.hypot(res.x - bot.x, res.z - bot.z);
    bot.x = res.x;
    bot.z = res.z;
    if (moved < speed * dt * 0.25) {
      // Blocked by obstacle — pick another patrol waypoint
      bot.waypointIdx = (bot.waypointIdx + 2) % PATROL_WAYPOINTS.length;
    }
  }

  private animateBotLimbs(bot: BotEntity, dt: number, moving: boolean) {
    if (moving) {
      bot.walkPhase += dt * 8.5;
      const swing = Math.sin(bot.walkPhase) * 0.42;
      bot.rig.leftLeg.rotation.x = swing;
      bot.rig.rightLeg.rotation.x = -swing;
      bot.rig.leftArm.rotation.x = -swing * 0.45;
      bot.rig.bodyPivot.position.y = Math.abs(Math.cos(bot.walkPhase)) * 0.045;
    }
    bot.rig.headGroup.rotation.x = -bot.recoilKick * 0.5;
    bot.rig.bodyPivot.rotation.x = -bot.recoilKick * 0.12;
  }

  private fireBotLaser(bot: BotEntity, damage: number, accuracy: number) {
    this.sound.playBotLaser();
    bot.rig.muzzlePoint.getWorldPosition(_v3C);

    const hitChance = Math.random() <= accuracy;
    if (hitChance && this.playerAlive) {
      const target = _v3A.set(this.playerX, this.playerY + 1.38, this.playerZ);
      this.spawnTracer(_v3C, target, 0xff3b30, 1.4);
      this.applyDamageToPlayer(damage, bot.x, bot.z);
    } else {
      const miss = _v3A.set(
        this.playerX + (Math.random() - 0.5) * 2.8,
        this.playerY + 0.8 + Math.random() * 1.4,
        this.playerZ + (Math.random() - 0.5) * 2.8,
      );
      this.spawnTracer(_v3C, miss, 0xff6b35, 1.0);
    }
  }

  private applyDamageToPlayer(amount: number, fromX: number, fromZ: number) {
    if (!this.playerAlive) return;
    this.playerHp = Math.max(0, this.playerHp - amount);
    this.damageFlash = Math.min(1, this.damageFlash + 0.55);
    this.trauma = Math.min(0.6, this.trauma + 0.24);
    this.sound.playPlayerHurt();

    // Calculate relative angle of incoming damage for HUD arc indicator
    const dx = fromX - this.playerX;
    const dz = fromZ - this.playerZ;
    const worldAngle = Math.atan2(dx, -dz); // 0 = -Z (forward)
    this.damageAngle = worldAngle + this.playerYaw;
    this.damageAngleTimer = 0.7;

    if (this.playerHp <= 0) {
      this.playerAlive = false;
      this.deaths += 1;
      this.botScore += SCORE_BOT_KILL_PLAYER;
      this.playerRespawnTimer = PLAYER_RESPAWN_DELAY;
      this.isReloading = false;
      this.isAds = false;
      this.killStreak = 0;
      this.showCallout('ELIMINATED', 'warning', 'Respawn dalam 2 detik', 1.9);
    }
    this.emitHud();
  }

  private updateParticlesAndTracers(dt: number) {
    let anySpark = false;
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      const p = this.sparks[i];
      if (!p.active) continue;
      anySpark = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.sparkInstanced.setMatrixAt(i, _mat4);
        continue;
      }
      p.vel.y -= 14 * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.05) {
        p.pos.y = 0.05;
        p.vel.y *= -0.35;
      }
      const s = p.size * (1 - p.life / p.maxLife);
      _v3A.set(p.pos.x, p.pos.y, p.pos.z);
      _scaleV.set(s, s, s);
      _quatA.identity();
      _mat4.compose(_v3A, _quatA, _scaleV);
      this.sparkInstanced.setMatrixAt(i, _mat4);
      this.sparkInstanced.setColorAt(i, p.color);
    }
    if (anySpark) {
      this.sparkInstanced.instanceMatrix.needsUpdate = true;
      if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;
    }

    for (const t of this.tracers) {
      if (!t.mesh.visible) continue;
      t.life += dt;
      if (t.life >= t.maxLife) {
        t.mesh.visible = false;
        t.mat.opacity = 0;
      } else {
        t.mat.opacity = (1 - t.life / t.maxLife) * 0.9;
      }
    }
  }

  private updateCameraAndViewmodel(dt: number) {
    const speedHoriz = Math.hypot(this.playerVx, this.playerVz);
    const moveFactor = this.isGrounded ? Math.min(1, speedHoriz / PLAYER_WALK_SPEED) : 0;

    // Head bob synced to distance walked
    const bobY = Math.sin(this.walkDist * 1.42) * 0.045 * moveFactor;
    const bobX = Math.cos(this.walkDist * 0.71) * 0.028 * moveFactor;

    const shake = this.trauma * this.trauma;
    const shakePitch = (Math.random() - 0.5) * 0.04 * shake;
    const shakeYaw = (Math.random() - 0.5) * 0.04 * shake;

    this.camera.position.set(this.playerX, this.playerY + PLAYER_EYE_HEIGHT + bobY, this.playerZ);
    this.camera.rotation.set(
      this.playerPitch + this.recoilPitchVisual * 0.35 + shakePitch,
      this.playerYaw + shakeYaw,
      0,
    );

    // Smooth FOV transition for ADS zoom & sprint kick
    const spec = WEAPONS[this.weaponId];
    const isSprinting =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint) &&
      moveFactor > 0.5 &&
      !this.isAds;
    const targetFov = this.isAds ? spec.adsFov : isSprinting ? BASE_FOV + 6 : BASE_FOV;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 11, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Viewmodel sway, ADS positioning, reload tilt, and melee slash curve
    this.weaponRig.container.visible = this.playerAlive;
    this.lookSwayX = THREE.MathUtils.damp(this.lookSwayX, 0, 10, dt);
    this.lookSwayY = THREE.MathUtils.damp(this.lookSwayY, 0, 10, dt);

    let baseX = 0.25;
    let baseY = -0.18;
    let baseZ = -0.5;
    if (this.weaponId === 'pistol') {
      baseX = 0.22;
      baseY = -0.15;
      baseZ = -0.45;
    } else if (this.weaponId === 'baton') {
      baseX = 0.34;
      baseY = -0.22;
      baseZ = -0.48;
    }

    if (this.isAds && !spec.melee) {
      baseX = 0;
      baseY = this.weaponId === 'rifle' ? -0.13 : -0.095;
      baseZ = this.weaponId === 'rifle' ? -0.31 : -0.34;
    }

    let reloadDrop = 0;
    let reloadRoll = 0;
    if (this.isReloading && spec.reloadTime > 0) {
      const p = 1 - Math.max(0, this.reloadTimer / spec.reloadTime);
      const curve = Math.sin(p * Math.PI);
      reloadDrop = curve * 0.16;
      reloadRoll = curve * 0.42;
      const mag = this.weaponRig.magMeshes[this.weaponId];
      if (mag) {
        mag.position.y = (this.weaponId === 'rifle' ? -0.12 : -0.155) - curve * 0.18;
      }
    } else {
      const mag = this.weaponRig.magMeshes[this.weaponId];
      if (mag) {
        mag.position.y = this.weaponId === 'rifle' ? -0.12 : -0.155;
      }
    }

    let swingX = 0;
    let swingRotY = 0;
    let swingRotZ = 0;
    if (this.meleeSwingTimer > 0 && this.weaponId === 'baton') {
      const p = 1 - this.meleeSwingTimer / 0.28;
      const slash = Math.sin(p * Math.PI);
      swingX = -slash * 0.32;
      swingRotY = slash * 1.1;
      swingRotZ = slash * 0.9;
    }

    this.weaponRig.container.position.set(
      baseX + bobX * (this.isAds ? 0.2 : 0.7) + this.lookSwayX + swingX,
      baseY - Math.abs(bobY) * (this.isAds ? 0.15 : 0.8) + this.lookSwayY - this.weaponSwapOffset - reloadDrop,
      baseZ + this.gunKickZ,
    );
    this.weaponRig.container.rotation.set(
      this.gunKickRotX - reloadRoll * 0.35,
      swingRotY,
      reloadRoll + swingRotZ + (isSprinting ? -0.18 : 0),
    );
  }

  private emitHud() {
    const spec = WEAPONS[this.weaponId];
    const slot = this.getCurrentSlot();
    const speedHoriz = Math.hypot(this.playerVx, this.playerVz);
    const isMoving = speedHoriz > 1.2;
    const isSprinting =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint) &&
      isMoving &&
      !this.isAds;
    const spreadRad = computeWeaponSpread(this.weaponId, {
      isMoving,
      isSprinting,
      isAirborne: !this.isGrounded,
      isAds: this.isAds,
      recoilBloom: this.recoilBloom,
    });

    this.onHudUpdate({
      phase: this.phase,
      difficulty: this.difficulty,
      hp: Math.round(this.playerHp),
      maxHp: this.playerMaxHp,
      score: this.score,
      bestScore: this.bestScore,
      botScore: this.botScore,
      kills: this.kills,
      deaths: this.deaths,
      headshots: this.headshots,
      timeRemaining: this.timeRemaining,
      weaponId: this.weaponId,
      ammo: slot.ammo,
      magSize: spec.magSize,
      reserve: slot.reserve,
      isReloading: this.isReloading,
      reloadProgress: this.isReloading && spec.reloadTime > 0 ? 1 - Math.max(0, this.reloadTimer / spec.reloadTime) : 0,
      isAds: this.isAds,
      isSprinting,
      crosshairSpread: Math.round(spreadRad * 460),
      hitmarkerKind: this.hitmarkerKind,
      damageFlash: this.damageFlash,
      damageAngle: this.damageAngle,
      playerX: this.playerX,
      playerZ: this.playerZ,
      playerYaw: this.playerYaw,
      minimapBots: this.botEntities.map((b) => ({
        x: b.x,
        z: b.z,
        alive: b.alive,
        alerted: b.alerted,
      })),
      callout: this.callout,
      muted: this.sound.isMuted(),
      aimSensitivity: this.aimSensitivity,
      pointerLocked: this.pointerLocked,
      slots: this.slots.map((s) => ({ ...s })),
      snapshot: this.snapshot,
      respawnTimer: this.playerAlive ? 0 : Math.max(0, this.playerRespawnTimer),
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.unbindEvents();
    this.exitPointerLockSafe();
    this.clearBots();
    this.envRenderTarget?.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
