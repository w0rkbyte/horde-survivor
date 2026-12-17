import Phaser from "phaser";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { arenaConfig, gameBalance, gamePalette } from "../config/balance";
import type { EnemyType, PlayerClass } from "../types/gameTypes";
import { Enemy } from "./Enemy";
import { ExperienceOrb } from "./ExperienceOrb";
import { HeartPickup } from "./HeartPickup";
import { Player } from "./Player";
import { Projectile } from "./Projectile";

const adventurerRoot = `${import.meta.env.BASE_URL}assets/runtime/KayKit_Adventurers_2.0_FREE/`;
const skeletonRoot = `${import.meta.env.BASE_URL}assets/runtime/KayKit_Skeletons_1.1_FREE/`;
const forestRoot = `${import.meta.env.BASE_URL}assets/runtime/KayKit_Forest_Nature_Pack_1.0_FREE/`;
const playerHeight = 92;

const playerFiles: Readonly<Record<PlayerClass, { model: string; weapon: string }>> = {
  vanguard: { model: "Knight.glb", weapon: "sword_2handed.gltf" },
  ranger: { model: "Ranger.glb", weapon: "bow_withString.gltf" },
  mage: { model: "Mage.glb", weapon: "staff.gltf" },
};

const enemyFiles: Readonly<Record<EnemyType, string>> = {
  zombie: "Skeleton_Minion.glb",
  runner: "Skeleton_Rogue.glb",
  brute: "Skeleton_Warrior.glb",
  spitter: "Skeleton_Mage.glb",
  elite: "Skeleton_Warrior.glb",
  boss: "Skeleton_Warrior.glb",
};

const enemyAssetNames: Readonly<Record<EnemyType, string>> = {
  zombie: "minion",
  runner: "rogue",
  brute: "warrior",
  spitter: "mage",
  elite: "warrior",
  boss: "warrior",
};

const forestFiles = {
  bareTreeA: "Tree_Bare_1_A_Color1.gltf",
  bareTreeB: "Tree_Bare_2_A_Color1.gltf",
  evergreen: "Tree_2_A_Color1.gltf",
  bush: "Bush_1_A_Color1.gltf",
  rockA: "Rock_1_A_Color1.gltf",
  rockB: "Rock_3_A_Color1.gltf",
} as const;

interface ActorView {
  readonly root: THREE.Group;
  readonly weaponPivot: THREE.Group | null;
  readonly mixer: THREE.AnimationMixer;
  readonly idle: THREE.AnimationAction;
  readonly run: THREE.AnimationAction;
  readonly walk: THREE.AnimationAction;
  currentAction: THREE.AnimationAction;
}

interface EnemyView extends ActorView {
  readonly type: EnemyType;
}

interface ActorGroups {
  readonly enemies: Phaser.Physics.Arcade.Group;
  readonly projectiles: Phaser.Physics.Arcade.Group;
  readonly enemyProjectiles: Phaser.Physics.Arcade.Group;
  readonly orbs: Phaser.Physics.Arcade.Group;
  readonly hearts: Phaser.Physics.Arcade.Group;
}

interface ImpactParticleView {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  velocityX: number;
  velocityY: number;
  velocityZ: number;
  remaining: number;
  duration: number;
  baseScale: number;
}

interface TimedWorldEffect {
  readonly object: THREE.Object3D;
  readonly geometries: THREE.BufferGeometry[];
  readonly materials: THREE.Material[];
  readonly baseOpacities: number[];
  remaining: number;
  duration: number;
}

interface FloatingTextView {
  readonly sprite: THREE.Sprite;
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.SpriteMaterial;
  readonly duration: number;
  readonly riseSpeed: number;
  readonly width: number;
  readonly height: number;
  elapsed: number;
}

interface RuinedWallSegment {
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly angle: number;
  readonly height: number;
}

export class ThreeWorldView {
  private readonly loader = new GLTFLoader();
  private readonly gltfLoads = new Map<string, Promise<GLTF>>();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 1, 5000);
  private readonly raycaster = new THREE.Raycaster();
  private readonly aimNdc = new THREE.Vector2();
  private readonly aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly aimPoint = new THREE.Vector3();
  private readonly enemyTemplates = new Map<string, GLTF>();
  private readonly environmentTemplates = new Map<keyof typeof forestFiles, THREE.Object3D>();
  private readonly enemyViews = new Map<Enemy, EnemyView>();
  private readonly player: Player;
  private readonly actors: ActorGroups;
  private readonly tileMaterial = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0.02 });
  private readonly projectileGeometry = new THREE.IcosahedronGeometry(6, 1);
  private readonly impactParticleGeometry = new THREE.IcosahedronGeometry(2.6, 0);
  private readonly orbGeometry = new THREE.OctahedronGeometry(8, 0);
  private readonly shadowGeometry = new THREE.CircleGeometry(1, 24);
  private readonly heartGeometry: THREE.ExtrudeGeometry;
  private readonly shadowTexture: THREE.CanvasTexture;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly heartMaterial = new THREE.MeshStandardMaterial({
    color: 0xff6381,
    emissive: 0x9e1630,
    emissiveIntensity: 1.25,
    roughness: 0.28,
    metalness: 0.08,
  });
  private readonly playerShotMaterial = new THREE.MeshStandardMaterial({
    color: 0x9effe1,
    emissive: 0x3ed5a8,
    emissiveIntensity: 2.4,
    roughness: 0.25,
  });
  private readonly enemyShotMaterial = new THREE.MeshStandardMaterial({
    color: 0x9fe5ff,
    emissive: 0x378ac4,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });
  private readonly orbMaterial = new THREE.MeshStandardMaterial({
    color: 0xf2d6a5,
    emissive: 0xc98d36,
    emissiveIntensity: 1.8,
    roughness: 0.3,
  });
  private readonly playerShots = new Map<Projectile, THREE.Object3D>();
  private readonly enemyShots = new Map<Projectile, THREE.Object3D>();
  private readonly orbs = new Map<ExperienceOrb, THREE.Mesh>();
  private readonly hearts = new Map<HeartPickup, THREE.Mesh>();
  private readonly impactParticles: ImpactParticleView[] = [];
  private readonly timedWorldEffects: TimedWorldEffect[] = [];
  private readonly floatingTexts: FloatingTextView[] = [];
  private readonly canvas: HTMLCanvasElement;
  private playerView: ActorView | null = null;
  private playerClass: PlayerClass | null = null;
  private playerAnimationClips: Promise<THREE.AnimationClip[]> | null = null;
  private skeletonAnimationClips: Promise<THREE.AnimationClip[]> | null = null;
  private skeletonClips: THREE.AnimationClip[] | null = null;
  private arrowProjectileTemplate: THREE.Object3D | null = null;
  private playerLoadVersion = 0;
  private facingAngle = Math.PI / 2;
  private movementFacingAngle = Math.PI / 2;
  private cameraYaw = 0.3;
  private cameraElevation = 1.04;
  private cameraDistance = 1100;
  private readonly cameraTargetHeight = 54;
  private pointerButton: "left" | "right" | null = null;
  private cameraDragging = false;
  private lastPointerWasCameraDrag = false;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private attackStartedAt = Number.NEGATIVE_INFINITY;
  private attackFacingAngle = Math.PI / 2;
  private cameraShakeRemaining = 0;
  private cameraShakeIntensity = 0;
  private elapsed = 0;
  private disposed = false;
  private readonly preventContextMenu = (event: Event): void => event.preventDefault();

  constructor(private readonly gameScene: Phaser.Scene, player: Player, actors: ActorGroups) {
    this.player = player;
    this.actors = actors;
    this.heartGeometry = this.createHeartGeometry();
    this.shadowTexture = this.createShadowTexture();
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: this.shadowTexture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x111218, 1);
    this.canvas = this.renderer.domElement;
    this.canvas.className = "three-world-canvas";
    this.canvas.setAttribute("aria-hidden", "true");

    const gameCanvas = this.gameScene.game.canvas;
    const parent = gameCanvas.parentElement;
    if (!parent) {
      this.renderer.dispose();
      throw new Error("The game canvas must be attached before creating the 3D world.");
    }
    parent.insertBefore(this.canvas, gameCanvas);
    gameCanvas.classList.add("phaser-ui-canvas");

    this.scene.background = new THREE.Color(0x111218);
    this.scene.fog = new THREE.Fog(0x111218, 1450, 3800);
    const horizontalDistance = this.cameraDistance * Math.cos(this.cameraElevation);
    this.camera.position.set(
      player.x + Math.sin(this.cameraYaw) * horizontalDistance,
      this.cameraTargetHeight + this.cameraDistance * Math.sin(this.cameraElevation),
      player.y + Math.cos(this.cameraYaw) * horizontalDistance,
    );
    this.camera.lookAt(player.x, this.cameraTargetHeight, player.y);

    this.createLighting();
    this.createArena();
    this.createBoundaryWalls();
    this.createImpactParticlePool();
    this.resize();
    this.gameScene.scale.on(Phaser.Scale.Events.RESIZE, this.resize, this);
    this.gameScene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.gameScene.input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    this.gameScene.input.on(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    this.gameScene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
    gameCanvas.addEventListener("contextmenu", this.preventContextMenu);

    this.player.setVisible(false);
    void this.setPlayerClass(player.classType);
    void this.loadEnemyModels().catch((error: unknown) => {
      console.error("Unable to load the KayKit skeleton models for the 3D world.", error);
    });
    void this.loadEnvironment().catch((error: unknown) => {
      console.error("Unable to load the KayKit forest models for the 3D arena.", error);
    });
    void this.loadArrowProjectileModel().catch((error: unknown) => {
      console.error("Unable to load the KayKit arrow model for Ranger projectiles.", error);
    });
  }

  setPlayerClass(playerClass: PlayerClass): void {
    if (this.playerClass === playerClass && this.playerView) return;
    this.playerClass = playerClass;
    const version = ++this.playerLoadVersion;
    void this.loadPlayerClass(playerClass, version);
  }

  setFacingAngle(angle: number): void {
    this.facingAngle = angle;
  }

  getCameraYaw(): number {
    return this.cameraYaw;
  }

  showFloatingText(x: number, z: number, height: number, value: string, color: string, critical = false): void {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 144;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to create the 3D floating-text canvas.");

    context.font = `bold ${critical ? 76 : 58}px Arial, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineJoin = "round";
    context.lineWidth = critical ? 12 : 9;
    context.strokeStyle = "#17141d";
    context.strokeText(value, canvas.width / 2, canvas.height / 2);
    context.fillStyle = color;
    context.shadowColor = color;
    context.shadowBlur = critical ? 20 : 10;
    context.fillText(value, canvas.width / 2, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    const width = critical ? 172 : 126;
    const heightScale = critical ? 54 : 40;
    const duration = critical ? 1.05 : 0.78;
    sprite.position.set(x, height, z);
    sprite.scale.set(width, heightScale, 1);
    sprite.renderOrder = 20;
    this.scene.add(sprite);
    this.floatingTexts.push({
      sprite,
      texture,
      material,
      duration,
      riseSpeed: critical ? 78 : 56,
      width,
      height: heightScale,
      elapsed: 0,
    });
  }

  spawnImpactBurst(x: number, z: number, color: number, quantity: number, height = 28): void {
    for (let emitted = 0; emitted < quantity; emitted += 1) {
      let particle: ImpactParticleView | undefined;
      for (let index = 0; index < this.impactParticles.length; index += 1) {
        if (this.impactParticles[index].remaining <= 0) {
          particle = this.impactParticles[index];
          break;
        }
      }
      if (!particle) break;

      const direction = Math.random() * Math.PI * 2;
      const horizontalSpeed = 35 + Math.random() * 110;
      particle.velocityX = Math.cos(direction) * horizontalSpeed;
      particle.velocityY = 55 + Math.random() * 135;
      particle.velocityZ = Math.sin(direction) * horizontalSpeed;
      particle.duration = 0.36 + Math.random() * 0.16;
      particle.remaining = particle.duration;
      particle.baseScale = 0.7 + Math.random() * 0.7;
      particle.material.color.setHex(color);
      particle.material.opacity = 1;
      particle.mesh.position.set(x, height, z);
      particle.mesh.scale.setScalar(particle.baseScale);
      particle.mesh.visible = true;
    }
  }

  playMeleeSlash(x: number, z: number, angle: number, range: number, halfAngle: number): void {
    const points: THREE.Vector3[] = [];
    for (let index = 0; index <= 24; index += 1) {
      const direction = angle - halfAngle + (halfAngle * 2 * index) / 24;
      points.push(new THREE.Vector3(
        x + Math.cos(direction) * range,
        11,
        z + Math.sin(direction) * range,
      ));
    }
    const curve = new THREE.CatmullRomCurve3(points);
    const slash = new THREE.Group();
    slash.add(new THREE.Mesh(
      new THREE.TubeGeometry(curve, 32, 4, 6, false),
      new THREE.MeshBasicMaterial({ color: 0xc69b61, transparent: true, opacity: 0.55, depthWrite: false }),
    ));
    slash.add(new THREE.Mesh(
      new THREE.TubeGeometry(curve, 32, 1.25, 6, false),
      new THREE.MeshBasicMaterial({ color: 0xffedc4, transparent: true, opacity: 1, depthWrite: false }),
    ));
    this.addTimedWorldEffect(slash, 0.2);
  }

  playChainLightning(links: readonly { x: number; y: number }[]): void {
    if (links.length < 2) return;
    const lightning = new THREE.Group();
    for (let link = 1; link < links.length; link += 1) {
      const start = links[link - 1];
      const end = links[link];
      const points: THREE.Vector3[] = [new THREE.Vector3(start.x, 42, start.y)];
      const dx = end.x - start.x;
      const dz = end.y - start.y;
      for (let index = 1; index < 7; index += 1) {
        const progress = index / 7;
        const offset = (Math.random() - 0.5) * 34;
        points.push(new THREE.Vector3(
          start.x + dx * progress - (dz / (Math.hypot(dx, dz) || 1)) * offset,
          42 + (Math.random() - 0.5) * 20,
          start.y + dz * progress + (dx / (Math.hypot(dx, dz) || 1)) * offset,
        ));
      }
      points.push(new THREE.Vector3(end.x, 42, end.y));
      const curve = new THREE.CatmullRomCurve3(points);
      lightning.add(new THREE.Mesh(
        new THREE.TubeGeometry(curve, 16, 5, 5, false),
        new THREE.MeshBasicMaterial({ color: 0x438dab, transparent: true, opacity: 0.55, depthWrite: false }),
      ));
      lightning.add(new THREE.Mesh(
        new THREE.TubeGeometry(curve, 16, 1.6, 5, false),
        new THREE.MeshBasicMaterial({ color: 0xe7fbff, transparent: true, opacity: 1, depthWrite: false }),
      ));
      this.spawnImpactBurst(end.x, end.y, 0x9fe5ff, 4, 42);
    }
    this.addTimedWorldEffect(lightning, 0.2);
  }

  getAimAngle(pointerX: number, pointerY: number): number | null {
    const width = Math.max(1, this.gameScene.scale.width);
    const height = Math.max(1, this.gameScene.scale.height);
    this.aimNdc.set((pointerX / width) * 2 - 1, 1 - (pointerY / height) * 2);
    this.raycaster.setFromCamera(this.aimNdc, this.camera);
    const point = this.raycaster.ray.intersectPlane(this.aimPlane, this.aimPoint);
    if (!point || point.x < 0 || point.x > arenaConfig.width || point.z < 0 || point.z > arenaConfig.height) {
      return null;
    }
    return Phaser.Math.Angle.Between(this.player.x, this.player.y, point.x, point.z);
  }

  consumeCameraDrag(): boolean {
    const wasDragged = this.lastPointerWasCameraDrag;
    this.lastPointerWasCameraDrag = false;
    return wasDragged;
  }

  isCameraDragging(): boolean {
    return this.cameraDragging;
  }

  playAttack(): void {
    this.attackStartedAt = this.elapsed;
    this.attackFacingAngle = this.facingAngle;
  }

  shakeCamera(intensity: number): void {
    this.cameraShakeRemaining = Math.max(this.cameraShakeRemaining, 0.16);
    this.cameraShakeIntensity = Math.max(this.cameraShakeIntensity, intensity);
  }

  update(deltaMs: number): void {
    if (this.disposed) return;
    const delta = Math.min(deltaMs / 1000, 0.05);
    this.elapsed += delta;
    this.updatePlayer(delta);
    this.updateEnemies(delta);
    this.updateProjectiles(this.actors.projectiles, this.playerShots, this.playerShotMaterial, 1, true);
    this.updateProjectiles(this.actors.enemyProjectiles, this.enemyShots, this.enemyShotMaterial, 1);
    this.updateOrbs(delta);
    this.updateHearts();
    this.updateImpactParticles(delta);
    this.updateTimedWorldEffects(delta);
    this.updateFloatingTexts(delta);
    this.updateCamera(delta);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playerLoadVersion += 1;
    this.gameScene.scale.off(Phaser.Scale.Events.RESIZE, this.resize, this);
    this.gameScene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.gameScene.input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    this.gameScene.input.off(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    this.gameScene.input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
    this.gameScene.game.canvas.removeEventListener("contextmenu", this.preventContextMenu);
    this.canvas.remove();
    this.gameScene.game.canvas.classList.remove("phaser-ui-canvas");
    this.removeActor(this.playerView);
    this.playerView = null;
    for (const view of this.enemyViews.values()) this.removeActor(view);
    this.enemyViews.clear();
    this.disposeSceneResources();
    this.renderer.dispose();
  }

  private createLighting(): void {
    this.scene.add(new THREE.HemisphereLight(0x9eadd0, 0x211c1a, 1.55));
    const moon = new THREE.DirectionalLight(0xa6b7dd, 2.6);
    moon.position.set(-360, 720, 280);
    this.scene.add(moon);
  }

  private createImpactParticlePool(): void {
    for (let index = 0; index < 64; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.impactParticleGeometry, material);
      mesh.visible = false;
      this.scene.add(mesh);
      this.impactParticles.push({
        mesh,
        material,
        velocityX: 0,
        velocityY: 0,
        velocityZ: 0,
        remaining: 0,
        duration: 0,
        baseScale: 1,
      });
    }
  }

  private createArena(): void {
    const centerX = arenaConfig.width / 2;
    const centerZ = arenaConfig.height / 2;
    const background = new THREE.Mesh(
      new THREE.PlaneGeometry(arenaConfig.width + 1400, arenaConfig.height + 1400),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.createGroundTexture(),
        roughness: 1,
      }),
    );
    background.rotation.x = -Math.PI / 2;
    background.position.set(centerX, -0.1, centerZ);
    this.scene.add(background);

    const paverColumns = 24;
    const paverRows = 16;
    const paverCapacity = paverColumns * paverRows;
    const pavers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.tileMaterial, paverCapacity);
    const tileTransform = new THREE.Object3D();
    const stoneColors = [0x77736b, 0x625f5b, 0x504e4c, 0x898071, 0x5b5b59];
    let seed = 9137;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    let paverIndex = 0;
    for (let index = 0; index < paverCapacity; index += 1) {
      if (random() < 0.23) continue;
      const column = index % paverColumns;
      const row = Math.floor(index / paverColumns);
      const x = (column + 0.5 + (random() - 0.5) * 0.28) * (arenaConfig.width / paverColumns);
      const z = (row + 0.5 + (random() - 0.5) * 0.28) * (arenaConfig.height / paverRows);
      const width = 55 + random() * 25;
      const depth = 42 + random() * 24;
      const height = 2 + random() * 3;
      tileTransform.position.set(x, height / 2, z);
      const quarterTurn = Math.floor(random() * 4) * Math.PI / 2;
      tileTransform.rotation.set((random() - 0.5) * 0.04, quarterTurn + (random() - 0.5) * 0.12, (random() - 0.5) * 0.04);
      tileTransform.scale.set(width, height, depth);
      tileTransform.updateMatrix();
      pavers.setMatrixAt(paverIndex, tileTransform.matrix);
      pavers.setColorAt(paverIndex, new THREE.Color(stoneColors[Math.floor(random() * stoneColors.length)]));
      paverIndex += 1;
    }
    pavers.count = paverIndex;
    pavers.instanceMatrix.needsUpdate = true;
    if (pavers.instanceColor) pavers.instanceColor.needsUpdate = true;
    this.scene.add(pavers);

    this.addRubbleField();
    this.addRockyRidges();
    this.addRuinedWalls([
      { x: 510, z: 370, length: 270, angle: -0.08, height: 112 },
      { x: 1810, z: 350, length: 300, angle: 0.12, height: 136 },
      { x: 420, z: 1130, length: 270, angle: 0.14, height: 124 },
      { x: 1800, z: 1170, length: 300, angle: -0.12, height: 108 },
      { x: 770, z: 490, length: 150, angle: 0.25, height: 76 },
      { x: 1630, z: 510, length: 160, angle: -0.18, height: 82 },
      { x: 760, z: 1110, length: 155, angle: -0.3, height: 72 },
      { x: 1640, z: 1090, length: 150, angle: 0.35, height: 78 },
    ]);
  }

  private addRubbleField(): void {
    const capacity = 130;
    const rubble = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98 }),
      capacity,
    );
    const transform = new THREE.Object3D();
    const colors = [0x464745, 0x615d56, 0x777064, 0x514f4b, 0x898072];
    const centerX = arenaConfig.width / 2;
    const centerZ = arenaConfig.height / 2;
    let seed = 77123;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    let rockIndex = 0;

    for (let index = 0; index < capacity; index += 1) {
      const x = 24 + random() * (arenaConfig.width - 48);
      const z = 24 + random() * (arenaConfig.height - 48);
      const distanceFromCenter = Math.hypot(x - centerX, z - centerZ);
      if (distanceFromCenter < 250 && random() < 0.9) continue;

      const largeOutcrop = index % 17 === 0;
      const scale = largeOutcrop ? 28 + random() * 18 : 6 + random() * 14;
      const height = largeOutcrop ? 22 + random() * 24 : 6 + random() * 12;
      transform.position.set(x, height * 0.42, z);
      transform.rotation.set(random() * 0.35, random() * Math.PI, random() * 0.35);
      transform.scale.set(scale * (0.8 + random() * 0.6), height, scale * (0.75 + random() * 0.55));
      transform.updateMatrix();
      rubble.setMatrixAt(rockIndex, transform.matrix);
      rubble.setColorAt(rockIndex, new THREE.Color(colors[Math.floor(random() * colors.length)]));
      rockIndex += 1;
    }

    rubble.count = rockIndex;
    rubble.instanceMatrix.needsUpdate = true;
    if (rubble.instanceColor) rubble.instanceColor.needsUpdate = true;
    this.scene.add(rubble);
  }

  private addRockyRidges(): void {
    const ridges = [
      { x: 275, z: 280, angle: -0.42 },
      { x: 2115, z: 275, angle: 0.5 },
      { x: 260, z: 1320, angle: 0.36 },
      { x: 2130, z: 1310, angle: -0.48 },
      { x: 1190, z: 150, angle: 0.08 },
      { x: 1200, z: 1450, angle: -0.12 },
    ] as const;
    const rocksPerRidge = 7;
    const rocks = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98 }),
      ridges.length * rocksPerRidge,
    );
    const transform = new THREE.Object3D();
    const colors = [0x514f4b, 0x686258, 0x797064, 0x454644];
    let seed = 63917;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    let rockIndex = 0;

    for (const ridge of ridges) {
      for (let index = 0; index < rocksPerRidge; index += 1) {
        const along = (index - (rocksPerRidge - 1) / 2) * 55 + (random() - 0.5) * 38;
        const across = (random() - 0.5) * 105;
        const x = ridge.x + along * Math.cos(ridge.angle) - across * Math.sin(ridge.angle);
        const z = ridge.z - along * Math.sin(ridge.angle) - across * Math.cos(ridge.angle);
        const width = 32 + random() * 36;
        const height = 38 + random() * 52;
        transform.position.set(x, height * 0.6, z);
        transform.rotation.set(random() * 0.25, random() * Math.PI, random() * 0.25);
        transform.scale.set(width * (1.1 + random() * 0.7), height, width * (0.8 + random() * 0.5));
        transform.updateMatrix();
        rocks.setMatrixAt(rockIndex, transform.matrix);
        rocks.setColorAt(rockIndex, new THREE.Color(colors[Math.floor(random() * colors.length)]));
        rockIndex += 1;
      }
    }

    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.scene.add(rocks);
  }

  private addRuinedWalls(segments: readonly RuinedWallSegment[]): void {
    const blockSize = 90;
    const capacity = segments.reduce(
      (total, segment) => total + Math.ceil(segment.length / blockSize) * Math.ceil(segment.height / 38),
      0,
    );
    const walls = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96 }),
      capacity,
    );
    const transform = new THREE.Object3D();
    const colors = [0x655f59, 0x80766a, 0x585552, 0x72695e, 0x8b8172];
    let seed = 24681357;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    let blockIndex = 0;

    for (const segment of segments) {
      const columns = Math.ceil(segment.length / blockSize);
      const rows = Math.ceil(segment.height / 38);
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const gapChance = row === 0 ? 0.07 : 0.16 + row * 0.09;
          if (random() < gapChance) continue;

          const width = 64 + random() * 22;
          const height = 30 + random() * 15;
          const depth = 30 + random() * 18;
          const localX = (column - (columns - 1) / 2) * blockSize + (row % 2) * 38 + (random() - 0.5) * 12;
          const x = segment.x + localX * Math.cos(segment.angle);
          const z = segment.z - localX * Math.sin(segment.angle);
          transform.position.set(x, height / 2 + row * 38, z);
          transform.rotation.set((random() - 0.5) * 0.08, segment.angle + (random() - 0.5) * 0.1, (random() - 0.5) * 0.08);
          transform.scale.set(width, height, depth);
          transform.updateMatrix();
          walls.setMatrixAt(blockIndex, transform.matrix);
          walls.setColorAt(blockIndex, new THREE.Color(colors[Math.floor(random() * colors.length)]));
          blockIndex += 1;
        }
      }
    }

    walls.count = blockIndex;
    walls.instanceMatrix.needsUpdate = true;
    if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
    this.scene.add(walls);
  }

  private createGroundTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to create the arena ground texture.");

    context.fillStyle = "#55534f";
    context.fillRect(0, 0, size, size);
    const colors = ["#77736a", "#68645d", "#3f4140", "#8b8172", "#52514d", "#716b60"];
    let seed = 314159;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let index = 0; index < 9000; index += 1) {
      context.globalAlpha = 0.12 + random() * 0.28;
      context.fillStyle = colors[Math.floor(random() * colors.length)];
      const patchSize = 1 + Math.floor(random() * 5);
      context.fillRect(random() * size, random() * size, patchSize, patchSize);
    }
    context.globalAlpha = 1;

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(12, 9);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  private createShadowTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to create actor grounding shadows.");

    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(8, 7, 12, 0.48)");
    gradient.addColorStop(0.55, "rgba(8, 7, 12, 0.28)");
    gradient.addColorStop(1, "rgba(8, 7, 12, 0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(canvas);
  }

  private createHeartGeometry(): THREE.ExtrudeGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.3);
    shape.bezierCurveTo(0.55, 0.95, 1.45, 0.78, 1.45, -0.05);
    shape.bezierCurveTo(1.45, -0.72, 0.55, -1.32, 0, -1.7);
    shape.bezierCurveTo(-0.55, -1.32, -1.45, -0.72, -1.45, -0.05);
    shape.bezierCurveTo(-1.45, 0.78, -0.55, 0.95, 0, 0.3);
    return new THREE.ExtrudeGeometry(shape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.08,
      bevelThickness: 0.08,
      curveSegments: 12,
      steps: 1,
    });
  }

  private createBoundaryWalls(): void {
    const segments: RuinedWallSegment[] = [
      { x: 260, z: 14, length: 380, angle: 0, height: 155 },
      { x: 910, z: 18, length: 430, angle: 0, height: 118 },
      { x: 1750, z: 8, length: 420, angle: 0, height: 172 },
      { x: 390, z: arenaConfig.height - 10, length: 520, angle: 0, height: 135 },
      { x: 1330, z: arenaConfig.height - 16, length: 340, angle: 0, height: 176 },
      { x: 2050, z: arenaConfig.height - 12, length: 360, angle: 0, height: 110 },
      { x: 12, z: 320, length: 360, angle: Math.PI / 2, height: 148 },
      { x: 18, z: 1110, length: 450, angle: Math.PI / 2, height: 178 },
      { x: arenaConfig.width - 12, z: 420, length: 430, angle: Math.PI / 2, height: 122 },
      { x: arenaConfig.width - 14, z: 1200, length: 360, angle: Math.PI / 2, height: 165 },
    ];
    this.addRuinedWalls(segments);
  }

  private async loadPlayerClass(playerClass: PlayerClass, version: number): Promise<void> {
    try {
      const assets = playerFiles[playerClass];
      const [character, weapon, clips] = await Promise.all([
        this.loadGltf(`${adventurerRoot}Characters/gltf/${assets.model}`),
        this.loadGltf(`${adventurerRoot}Assets/gltf/${assets.weapon}`),
        this.loadAnimations("player"),
      ]);
      if (this.disposed || version !== this.playerLoadVersion) return;

      const actor = this.createActor(character, clips, playerHeight, weapon, true);
      this.removeActor(this.playerView);
      this.playerView = actor;
      this.playerClass = playerClass;
      this.scene.add(actor.root);
      this.player.setVisible(false);
    } catch (error) {
      if (this.disposed || version !== this.playerLoadVersion) return;
      console.error(`Unable to load the 3D ${playerClass} model.`, error);
    }
  }

  private async loadEnemyModels(): Promise<void> {
    const types = Object.keys(enemyFiles) as EnemyType[];
    const uniqueFiles = [...new Set(types.map((type) => enemyFiles[type]))];
    const [clips, ...models] = await Promise.all([
      this.loadAnimations("skeleton"),
      ...uniqueFiles.map((file) => this.loadGltf(`${skeletonRoot}characters/gltf/${file}`)),
    ]);
    if (this.disposed) return;

    this.skeletonClips = clips;
    uniqueFiles.forEach((file, index) => {
      const kind = file.replace("Skeleton_", "").replace(".glb", "").toLowerCase();
      this.enemyTemplates.set(kind, models[index]);
    });
    this.updateEnemies(0, clips);
  }

  private async loadEnvironment(): Promise<void> {
    const root = `${forestRoot}Assets/gltf/`;
    const entries = Object.entries(forestFiles) as [keyof typeof forestFiles, string][];
    const models = await Promise.all(entries.map(([, file]) => this.loadGltf(`${root}${file}`)));
    if (this.disposed) return;

    entries.forEach(([kind], index) => {
      const model = SkeletonUtils.clone(models[index].scene);
      this.darkenModel(model, kind === "evergreen" || kind === "bush" ? 0.48 : 0.68);
      this.environmentTemplates.set(kind, model);
    });
    this.placeForestProps();
  }

  private placeForestProps(): void {
    const centerX = arenaConfig.width / 2;
    const centerZ = arenaConfig.height / 2;
    for (let index = 0; index < 12; index += 1) {
      const angle = (index / 12) * Math.PI * 2 + 0.17;
      const x = centerX + Math.cos(angle) * 1110;
      const z = centerZ + Math.sin(angle) * 710;
      const kind = index % 2 === 0 ? "bareTreeA" : "bareTreeB";
      this.addEnvironmentInstance(kind, x, z, 105 + (index % 4) * 14, angle * 1.7);
    }

    for (let index = 0; index < 32; index += 1) {
      const angle = index * 2.399963;
      const radius = 680 + (index % 5) * 52;
      const kind = index % 2 === 0 ? "rockA" : "rockB";
      this.addEnvironmentInstance(
        kind,
        centerX + Math.cos(angle) * radius,
        centerZ + Math.sin(angle) * radius * 0.62,
        32 + (index % 5) * 8,
        angle,
      );
    }
  }

  private addEnvironmentInstance(
    kind: keyof typeof forestFiles,
    x: number,
    z: number,
    targetHeight: number,
    rotation: number,
  ): void {
    const template = this.environmentTemplates.get(kind);
    if (!template) return;
    const object = template.clone(true);
    this.fitModel(object, targetHeight);
    object.position.x += x;
    object.position.z += z;
    object.rotation.y = rotation;
    this.scene.add(object);
  }

  private async loadAnimations(kind: "player" | "skeleton"): Promise<THREE.AnimationClip[]> {
    const cached = kind === "player" ? this.playerAnimationClips : this.skeletonAnimationClips;
    if (cached) return cached;

    const root = kind === "player" ? adventurerRoot : skeletonRoot;
    const request = Promise.all([
      this.loadGltf(`${root}Animations/gltf/Rig_Medium/Rig_Medium_General.glb`),
      this.loadGltf(`${root}Animations/gltf/Rig_Medium/Rig_Medium_MovementBasic.glb`),
    ]).then(([general, movement]) => [...general.animations, ...movement.animations]);

    if (kind === "player") this.playerAnimationClips = request;
    else this.skeletonAnimationClips = request;
    return request;
  }

  private loadGltf(url: string): Promise<GLTF> {
    let request = this.gltfLoads.get(url);
    if (!request) {
      request = this.loader.loadAsync(url);
      this.gltfLoads.set(url, request);
    }
    return request;
  }

  private async loadArrowProjectileModel(): Promise<void> {
    const gltf = await this.loadGltf(`${adventurerRoot}Assets/gltf/arrow_bow.gltf`);
    if (this.disposed) return;

    const template = gltf.scene;
    template.visible = false;
    this.arrowProjectileTemplate = template;
    this.scene.add(template);

    for (const [projectile, oldVisual] of this.playerShots) {
      if (oldVisual.userData.isArrow) continue;
      const arrow = template.clone(true);
      arrow.visible = oldVisual.visible;
      arrow.position.copy(oldVisual.position);
      arrow.rotation.copy(oldVisual.rotation);
      arrow.userData.isArrow = true;
      this.scene.remove(oldVisual);
      this.scene.add(arrow);
      this.playerShots.set(projectile, arrow);
    }
  }

  private createActor(
    gltf: GLTF,
    clips: THREE.AnimationClip[],
    height: number,
    weapon?: GLTF,
    includeShadow = false,
  ): ActorView {
    const model = SkeletonUtils.clone(gltf.scene);
    this.fitModel(model, height);
    const weaponPivot = weapon ? this.attachWeapon(model, weapon.scene) : null;

    const root = new THREE.Group();
    if (includeShadow) {
      const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.12;
      shadow.scale.set(height * 0.31, height * 0.22, 1);
      shadow.renderOrder = 1;
      root.add(shadow);
    }
    root.add(model);
    const mixer = new THREE.AnimationMixer(root);
    const idle = mixer.clipAction(this.requireClip(clips, "Idle_A"));
    const run = mixer.clipAction(this.requireClip(clips, "Running_A"));
    const walk = mixer.clipAction(this.requireClip(clips, "Walking_A"));
    idle.play();
    return { root, weaponPivot, mixer, idle, run, walk, currentAction: idle };
  }

  private attachWeapon(model: THREE.Object3D, weaponScene: THREE.Group): THREE.Group {
    const weapon = weaponScene.clone(true);
    weapon.scale.setScalar(0.72);
    const pivot = new THREE.Group();
    pivot.add(weapon);
    const handSlot = model.getObjectByName("handslotr") ?? model.getObjectByName("handr");
    if (handSlot) {
      handSlot.add(pivot);
    } else {
      pivot.position.set(0.32, 1.05, 0.04);
      model.add(pivot);
      console.warn("A KayKit character hand slot was not found; attaching its weapon to a visual fallback point.");
    }
    return pivot;
  }

  private requireClip(clips: THREE.AnimationClip[], name: string): THREE.AnimationClip {
    const clip = clips.find((candidate) => candidate.name === name);
    if (!clip) throw new Error(`The KayKit character animation "${name}" was not found.`);
    return clip;
  }

  private fitModel(model: THREE.Object3D, targetHeight: number): void {
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const dimensions = bounds.getSize(new THREE.Vector3());
    if (dimensions.y <= 0) throw new Error("A loaded KayKit model has no vertical size.");

    const center = bounds.getCenter(new THREE.Vector3());
    const scale = targetHeight / dimensions.y;
    model.scale.multiplyScalar(scale);
    model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  }

  private darkenModel(model: THREE.Object3D, brightness: number): void {
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      object.receiveShadow = true;
      const darken = (source: THREE.Material): THREE.Material => {
        const material = source.clone();
        if (material instanceof THREE.MeshStandardMaterial) {
          material.color.multiplyScalar(brightness);
          material.roughness = 0.95;
        }
        return material;
      };
      object.material = Array.isArray(object.material)
        ? object.material.map(darken)
        : darken(object.material);
    });
  }

  private updatePlayer(delta: number): void {
    if (!this.playerView) return;
    const actor = this.playerView;
    actor.root.position.set(this.player.x, 0, this.player.y);
    const velocity = (this.player.body as Phaser.Physics.Arcade.Body).velocity;
    const moving = velocity.lengthSq() > 25;
    this.selectAnimation(actor, moving, actor.walk);
    actor.mixer.update(delta);
    const attackProgress = (this.elapsed - this.attackStartedAt) / 0.34;
    const swing = attackProgress >= 0 && attackProgress <= 1 ? Math.sin(attackProgress * Math.PI) : 0;
    if (moving) {
      this.movementFacingAngle = Phaser.Math.Angle.Between(0, 0, velocity.x, velocity.y);
    }
    const facingAngle = swing > 0 ? this.attackFacingAngle : this.movementFacingAngle;
    actor.root.rotation.y = Math.PI / 2 - facingAngle + swing * 0.2;
    actor.root.rotation.z = -swing * 0.08;
    if (actor.weaponPivot) {
      actor.weaponPivot.rotation.set(-swing * 0.22, -swing * 1.35, swing * 0.55);
    }
  }

  private updateEnemies(delta: number, clips?: THREE.AnimationClip[]): void {
    const children = this.actors.enemies.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const object = children[index];
      if (!(object instanceof Enemy)) continue;

      if (!object.active) {
        const inactiveView = this.enemyViews.get(object);
        if (inactiveView) inactiveView.root.visible = false;
        continue;
      }

      const model = this.enemyTemplates.get(enemyAssetNames[object.type]);
      if (!model || !this.skeletonAnimationClips) {
        object.setVisible(false);
        continue;
      }

      let actor = this.enemyViews.get(object);
      if (!actor || actor.type !== object.type) {
        this.removeActor(actor);
        actor = {
          ...this.createActor(
          model,
          clips ?? this.skeletonClips ?? [],
          Math.max(58, gameBalance.enemies[object.type].radius * (object.type === "boss" ? 3 : 2.7)),
          ),
          type: object.type,
        };
        this.enemyViews.set(object, actor);
        this.scene.add(actor.root);
      }

      object.setVisible(false);
      actor.root.visible = true;
      actor.root.position.set(object.x, 0, object.y);
      actor.root.scale.setScalar(this.gameScene.time.now < object.hitFlashUntil ? object.hitScale : 1);
      actor.root.rotation.y = Math.PI / 2 - Phaser.Math.Angle.Between(object.x, object.y, this.player.x, this.player.y);
      this.selectAnimation(actor, (object.body as Phaser.Physics.Arcade.Body).velocity.lengthSq() > 25);
      actor.mixer.update(delta);
    }
  }

  private selectAnimation(
    actor: ActorView,
    moving: boolean,
    movementAction: THREE.AnimationAction = actor.run,
  ): void {
    const next = moving ? movementAction : actor.idle;
    if (next === actor.currentAction) return;
    next.reset().play();
    actor.currentAction.crossFadeTo(next, 0.16, false);
    actor.currentAction = next;
  }

  private updateProjectiles(
    group: Phaser.Physics.Arcade.Group,
    meshes: Map<Projectile, THREE.Object3D>,
    material: THREE.MeshStandardMaterial,
    deltaScale: number,
    useArrowModel = false,
  ): void {
    const children = group.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const object = children[index];
      if (!(object instanceof Projectile)) continue;
      if (!object.active) {
        const inactiveMesh = meshes.get(object);
        if (inactiveMesh) inactiveMesh.visible = false;
        continue;
      }

      let mesh = meshes.get(object);
      if (!mesh) {
        const arrowTemplate = useArrowModel ? this.arrowProjectileTemplate : null;
        const useArrow = arrowTemplate !== null;
        mesh = arrowTemplate
          ? arrowTemplate.clone(true)
          : new THREE.Mesh(this.projectileGeometry, material);
        mesh.userData.isArrow = useArrow;
        meshes.set(object, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = true;
      mesh.position.set(object.x, 16, object.y);
      const isArrow = mesh.userData.isArrow === true;
      mesh.scale.setScalar((isArrow ? 22 : 1) * (object.critical ? 1.45 : 1) * deltaScale);
      if (isArrow) {
        mesh.rotation.set(0, Math.PI / 2 - object.rotation, 0);
      } else {
        mesh.rotation.x += 0.08;
        mesh.rotation.y += 0.1;
      }
    }
  }

  private updateOrbs(delta: number): void {
    const children = this.actors.orbs.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const object = children[index];
      if (!(object instanceof ExperienceOrb)) continue;
      if (!object.active) {
        const inactiveMesh = this.orbs.get(object);
        if (inactiveMesh) inactiveMesh.visible = false;
        continue;
      }

      object.setVisible(false);
      let mesh = this.orbs.get(object);
      if (!mesh) {
        mesh = new THREE.Mesh(this.orbGeometry, this.orbMaterial);
        this.orbs.set(object, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = true;
      mesh.position.set(object.x, 15 + Math.sin(this.elapsed * 3 + object.x) * 3, object.y);
      mesh.rotation.y += delta * 1.8;
      mesh.rotation.x += delta * 0.7;
    }
  }

  private updateHearts(): void {
    const children = this.actors.hearts.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const object = children[index];
      if (!(object instanceof HeartPickup)) continue;
      if (!object.active) {
        const inactiveMesh = this.hearts.get(object);
        if (inactiveMesh) inactiveMesh.visible = false;
        continue;
      }

      object.setVisible(false);
      let mesh = this.hearts.get(object);
      if (!mesh) {
        mesh = new THREE.Mesh(this.heartGeometry, this.heartMaterial);
        mesh.scale.setScalar(9);
        this.hearts.set(object, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = true;
      mesh.position.set(object.x, 33 + Math.sin(this.elapsed * 3 + object.x) * 5, object.y);
      mesh.quaternion.copy(this.camera.quaternion);
      mesh.rotateZ(Math.sin(this.elapsed * 2 + object.y) * 0.08);
    }
  }

  private updateImpactParticles(delta: number): void {
    for (let index = 0; index < this.impactParticles.length; index += 1) {
      const particle = this.impactParticles[index];
      if (particle.remaining <= 0) continue;

      particle.remaining = Math.max(0, particle.remaining - delta);
      particle.velocityY -= 280 * delta;
      particle.velocityX *= 1 - delta * 1.8;
      particle.velocityZ *= 1 - delta * 1.8;
      particle.mesh.position.x += particle.velocityX * delta;
      particle.mesh.position.y += particle.velocityY * delta;
      particle.mesh.position.z += particle.velocityZ * delta;
      const fade = particle.remaining / particle.duration;
      particle.material.opacity = fade;
      particle.mesh.scale.setScalar(particle.baseScale * (0.25 + fade * 0.75));
      if (particle.remaining === 0) particle.mesh.visible = false;
    }
  }

  private updateTimedWorldEffects(delta: number): void {
    for (let index = this.timedWorldEffects.length - 1; index >= 0; index -= 1) {
      const effect = this.timedWorldEffects[index];
      effect.remaining = Math.max(0, effect.remaining - delta);
      const fade = effect.remaining / effect.duration;
      effect.materials.forEach((material, materialIndex) => {
        material.opacity = effect.baseOpacities[materialIndex] * fade;
      });
      if (effect.remaining > 0) continue;

      this.scene.remove(effect.object);
      effect.geometries.forEach((geometry) => geometry.dispose());
      effect.materials.forEach((material) => material.dispose());
      this.timedWorldEffects.splice(index, 1);
    }
  }

  private updateFloatingTexts(delta: number): void {
    for (let index = this.floatingTexts.length - 1; index >= 0; index -= 1) {
      const text = this.floatingTexts[index];
      text.elapsed += delta;
      text.sprite.position.y += text.riseSpeed * delta;
      const fade = Math.max(0, 1 - text.elapsed / text.duration);
      text.material.opacity = fade;
      const scale = 1 + (1 - fade) * 0.12;
      text.sprite.scale.set(text.width * scale, text.height * scale, 1);
      if (text.elapsed < text.duration) continue;

      this.scene.remove(text.sprite);
      text.texture.dispose();
      text.material.dispose();
      this.floatingTexts.splice(index, 1);
    }
  }

  private addTimedWorldEffect(object: THREE.Object3D, duration: number): void {
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const baseOpacities: number[] = [];
    object.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) geometries.push(child.geometry);
      if (!(child instanceof THREE.Mesh) && !(child instanceof THREE.Line)) return;
      const attached = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of attached) {
        materials.push(material);
        baseOpacities.push(material.opacity);
      }
    });
    this.scene.add(object);
    this.timedWorldEffects.push({ object, geometries, materials, baseOpacities, remaining: duration, duration });
  }

  private updateCamera(delta: number): void {
    const damping = 1 - Math.exp(-delta * 5);
    const horizontalDistance = this.cameraDistance * Math.cos(this.cameraElevation);
    const targetX = this.player.x + Math.sin(this.cameraYaw) * horizontalDistance;
    const targetY = this.cameraTargetHeight + this.cameraDistance * Math.sin(this.cameraElevation);
    const targetZ = this.player.y + Math.cos(this.cameraYaw) * horizontalDistance;
    this.camera.position.x += (targetX - this.camera.position.x) * damping;
    this.camera.position.y += (targetY - this.camera.position.y) * damping;
    this.camera.position.z += (targetZ - this.camera.position.z) * damping;
    this.camera.lookAt(this.player.x, this.cameraTargetHeight, this.player.y);
    if (this.cameraShakeRemaining > 0) {
      this.cameraShakeRemaining = Math.max(0, this.cameraShakeRemaining - delta);
      const falloff = this.cameraShakeRemaining / 0.16;
      const shake = this.cameraShakeIntensity * falloff * 12;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * shake;
      if (this.cameraShakeRemaining === 0) this.cameraShakeIntensity = 0;
    }
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (!pointer.leftButtonDown() && !pointer.rightButtonDown()) return;
    this.pointerButton = pointer.rightButtonDown() ? "right" : "left";
    this.cameraDragging = false;
    this.lastPointerWasCameraDrag = false;
    this.pointerStartX = pointer.x;
    this.pointerStartY = pointer.y;
    this.lastPointerX = pointer.x;
    this.lastPointerY = pointer.y;
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    if (!this.pointerButton) return;
    if (!this.cameraDragging) {
      if (Math.hypot(pointer.x - this.pointerStartX, pointer.y - this.pointerStartY) < 6) return;
      this.cameraDragging = true;
    }
    this.cameraYaw -= (pointer.x - this.lastPointerX) * 0.006;
    this.cameraElevation = Phaser.Math.Clamp(
      this.cameraElevation + (pointer.y - this.lastPointerY) * 0.004,
      0.24,
      1.15,
    );
    this.lastPointerX = pointer.x;
    this.lastPointerY = pointer.y;
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    this.lastPointerWasCameraDrag = this.cameraDragging;
    this.pointerButton = pointer.rightButtonDown() ? "right" : pointer.leftButtonDown() ? "left" : null;
    this.cameraDragging = this.pointerButton !== null && this.cameraDragging;
    this.lastPointerX = pointer.x;
    this.lastPointerY = pointer.y;
  }

  private resize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.gameScene.scale.width);
    const height = Math.max(1, this.gameScene.scale.height);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private removeActor(actor: ActorView | null | undefined): void {
    if (!actor) return;
    actor.mixer.stopAllAction();
    this.scene.remove(actor.root);
  }

  private disposeSceneResources(): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) geometries.add(object.geometry);
      if (!(object instanceof THREE.Mesh) && !(object instanceof THREE.Line) && !(object instanceof THREE.Sprite)) return;
      const attached = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of attached) {
        materials.add(material);
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) textures.add(value);
        }
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    this.scene.clear();
    this.tileMaterial.dispose();
    this.projectileGeometry.dispose();
    this.impactParticleGeometry.dispose();
    this.orbGeometry.dispose();
    this.shadowGeometry.dispose();
    this.shadowTexture.dispose();
    this.shadowMaterial.dispose();
    this.heartGeometry.dispose();
    this.heartMaterial.dispose();
    this.playerShotMaterial.dispose();
    this.enemyShotMaterial.dispose();
    this.orbMaterial.dispose();
  }
}
