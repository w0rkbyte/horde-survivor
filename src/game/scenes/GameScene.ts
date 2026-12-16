import Phaser from "phaser";
import { arenaConfig, gameBalance, gamePalette } from "../config/balance";
import { Enemy } from "../entities/Enemy";
import { ExperienceOrb } from "../entities/ExperienceOrb";
import { Player, type PlayerInput } from "../entities/Player";
import { Projectile } from "../entities/Projectile";
import { AudioManager } from "../managers/AudioManager";
import { SaveManager } from "../managers/SaveManager";
import { applyUpgrade, chooseUpgrades } from "../systems/upgrades";
import type { EnemyType, PlayerClass, SavedData } from "../types/gameTypes";

type GameMode = "menu" | "playing" | "paused" | "upgrading" | "gameover";
type PhysicsObject =
  | Phaser.Types.Physics.Arcade.GameObjectWithBody
  | Phaser.Physics.Arcade.Body
  | Phaser.Physics.Arcade.StaticBody
  | Phaser.Tilemaps.Tile;

const enemyCompositions: readonly (readonly EnemyType[])[] = [
  ["zombie", "zombie", "runner"],
  ["zombie", "runner", "spitter"],
  ["zombie", "runner", "brute", "spitter"],
  ["runner", "brute", "spitter", "elite"],
];

const playerAccent: Record<PlayerClass, number> = {
  vanguard: gamePalette.gold,
  ranger: gamePalette.blood,
  mage: gamePalette.arcane,
};

export class GameScene extends Phaser.Scene {
  private player!: Player;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private movementKeys!: {
    w: Phaser.Input.Keyboard.Key;
    a: Phaser.Input.Keyboard.Key;
    s: Phaser.Input.Keyboard.Key;
    d: Phaser.Input.Keyboard.Key;
  };
  private dashKey!: Phaser.Input.Keyboard.Key;
  private readonly saveManager = new SaveManager();
  private readonly audio = new AudioManager();
  private savedData!: SavedData;
  private enemies!: Phaser.Physics.Arcade.Group;
  private projectiles!: Phaser.Physics.Arcade.Group;
  private enemyProjectiles!: Phaser.Physics.Arcade.Group;
  private orbs!: Phaser.Physics.Arcade.Group;
  private particles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private hud!: Phaser.GameObjects.Container;
  private hudButtons!: Phaser.GameObjects.Text[];
  private modal: Phaser.GameObjects.Container | null = null;
  private modalButtons: {
    object: Phaser.GameObjects.Rectangle | Phaser.GameObjects.Text;
    offsetX: number;
    offsetY: number;
  }[] = [];
  private healthBar!: Phaser.GameObjects.Graphics;
  private xpBar!: Phaser.GameObjects.Graphics;
  private hudText!: Phaser.GameObjects.Text;
  private secondaryHudText!: Phaser.GameObjects.Text;
  private mode: GameMode = "menu";
  private selectedClass: PlayerClass = "ranger";
  private wave = 1;
  private kills = 0;
  private survivalMs = 0;
  private waveElapsedMs = 0;
  private spawnElapsedMs = 0;
  private nextShotAt = 0;
  private pendingUpgradeChoices = 0;
  private hudElapsedMs = 0;

  constructor() {
    super("game");
  }

  create(): void {
    this.savedData = this.saveManager.load();
    this.audio.enabled = this.savedData.soundEnabled;
    this.physics.world.setBounds(0, 0, arenaConfig.width, arenaConfig.height);
    this.createTextures();
    this.drawArena();
    this.createPools();

    this.player = new Player(this, arenaConfig.width / 2, arenaConfig.height / 2, this.selectedClass);
    this.cameras.main
      .setBounds(0, 0, arenaConfig.width, arenaConfig.height)
      .startFollow(this.player, true, 0.12, 0.12);

    const keyboard = this.input.keyboard;
    if (!keyboard) throw new Error("Keyboard input is unavailable.");
    this.cursors = keyboard.createCursorKeys();
    this.movementKeys = {
      w: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      a: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      s: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      d: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
    this.dashKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);
    keyboard.on("keydown", this.onKeyDown, this);

    this.createHud();
    this.physics.add.collider(this.enemies, this.enemies);
    this.physics.add.overlap(this.projectiles, this.enemies, (shot, target) => {
      this.onPlayerProjectileHit(shot, target);
    });
    this.physics.add.overlap(this.enemyProjectiles, this.player, (shot) => {
      this.onEnemyProjectileHit(shot);
    });
    this.physics.add.overlap(this.orbs, this.player, (_player, orb) => {
      this.collectOrb(orb);
    });
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown, this);
    this.showMainMenu();
    this.onResize();
  }

  update(_time: number, delta: number): void {
    if (this.mode !== "playing") {
      return;
    }

    const now = this.time.now;
    const input: PlayerInput = {
      left: this.cursors.left.isDown || this.movementKeys.a.isDown,
      right: this.cursors.right.isDown || this.movementKeys.d.isDown,
      up: this.cursors.up.isDown || this.movementKeys.w.isDown,
      down: this.cursors.down.isDown || this.movementKeys.s.isDown,
      dash: Phaser.Input.Keyboard.JustDown(this.dashKey),
    };
    this.player.updateMovement(input, now);
    this.updateAutoAttack(now);

    this.survivalMs += delta;
    this.waveElapsedMs += delta;
    this.spawnElapsedMs += delta;
    this.hudElapsedMs += delta;
    if (this.waveElapsedMs >= gameBalance.waves.durationMs) this.advanceWave();

    const spawnInterval = Math.max(
      gameBalance.waves.minimumSpawnMs,
      gameBalance.waves.initialSpawnMs - (this.wave - 1) * gameBalance.waves.spawnReductionPerWave,
    );
    if (this.spawnElapsedMs >= spawnInterval) {
      this.spawnElapsedMs -= spawnInterval;
      this.spawnEnemy(this.chooseEnemyType());
    }

    this.updateEnemies(now);
    this.updateProjectiles(now);
    this.updateOrbAttraction();
    if (this.hudElapsedMs >= 100) {
      this.hudElapsedMs %= 100;
      this.updateHud();
    }
  }

  private createTextures(): void {
    for (const playerClass of ["vanguard", "ranger", "mage"] as const) {
      this.createPlayerTexture(playerClass);
    }
    for (const enemyType of Object.keys(gameBalance.enemies) as EnemyType[]) {
      this.createEnemyTexture(enemyType);
    }
    this.makeDiscTexture("orb", 18, gamePalette.gold, 0xf2d6a5, 2);
    this.makeDiscTexture("spark", 8, 0xe9f9ff, 0xffffff, 0);
    if (!this.textures.exists("projectile")) {
      const shot = this.make.graphics({ x: 0, y: 0 });
      shot.fillStyle(gamePalette.arcane, 1);
      shot.fillRoundedRect(0, 0, 22, 8, 4);
      shot.fillStyle(0xd8f7ff, 1);
      shot.fillCircle(18, 4, 3);
      shot.generateTexture("projectile", 22, 8);
      shot.destroy();
    }
  }

  private makeDiscTexture(key: string, size: number, color: number, stroke: number, lineWidth: number): void {
    if (this.textures.exists(key)) return;
    const graphics = this.make.graphics({ x: 0, y: 0 });
    graphics.fillStyle(color, 1);
    graphics.fillCircle(size / 2, size / 2, size / 2 - 1);
    if (lineWidth > 0) {
      graphics.lineStyle(lineWidth, stroke, 1);
      graphics.strokeCircle(size / 2, size / 2, size / 2 - lineWidth / 2);
    }
    graphics.generateTexture(key, size, size);
    graphics.destroy();
  }

  private createPlayerTexture(playerClass: PlayerClass): void {
    const key = `player-${playerClass}`;
    if (this.textures.exists(key)) return;
    const graphics = this.make.graphics({ x: 0, y: 0 });
    const accent = playerAccent[playerClass];
    graphics.fillStyle(0x08090d, 0.62).fillEllipse(32, 49, 42, 13);
    graphics.fillStyle(0x292630, 1).fillRoundedRect(16, 23, 32, 33, 12);
    graphics.fillStyle(accent, 1).fillRoundedRect(20, 25, 24, 28, 9);
    graphics.fillStyle(0x17171e, 1).fillCircle(32, 18, 11);
    graphics.fillStyle(gamePalette.gold, 1).fillCircle(32, 18, 7);
    graphics.fillStyle(0x17171e, 1).fillCircle(32, 19, 5);
    graphics.fillStyle(0xd8c9b2, 1).fillCircle(29, 19, 1.4).fillCircle(35, 19, 1.4);
    graphics.lineStyle(4, 0x292630, 1);
    graphics.lineBetween(19, 31, 10, 40);
    graphics.lineBetween(45, 31, 54, 40);

    if (playerClass === "vanguard") {
      graphics.fillStyle(gamePalette.gold, 1).fillRoundedRect(11, 34, 8, 13, 3);
      graphics.lineStyle(5, 0xd7d1c9, 1);
      graphics.lineBetween(45, 33, 58, 18);
      graphics.lineStyle(3, gamePalette.gold, 1);
      graphics.lineBetween(46, 28, 54, 36);
      graphics.lineStyle(2, 0xffffff, 0.85);
      graphics.lineBetween(49, 28, 59, 16);
    } else if (playerClass === "ranger") {
      graphics.lineStyle(4, gamePalette.gold, 1).arc(16, 31, 13, -1.2, 1.2, false);
      graphics.lineStyle(2, 0xd8c9b2, 0.9);
      graphics.lineBetween(19, 20, 19, 43);
      graphics.lineStyle(3, 0x292630, 1);
      graphics.lineBetween(44, 34, 57, 22);
      graphics.fillStyle(gamePalette.blood, 1).fillCircle(54, 24, 3);
    } else {
      graphics.fillStyle(gamePalette.magic, 1).fillTriangle(17, 35, 32, 58, 47, 35);
      graphics.lineStyle(4, 0x292630, 1).lineBetween(48, 38, 56, 12);
      graphics.lineStyle(2, gamePalette.gold, 1).lineBetween(48, 38, 56, 12);
      graphics.fillStyle(gamePalette.arcane, 1).fillCircle(57, 10, 5);
      graphics.lineStyle(2, 0xa9eaff, 0.9).strokeCircle(57, 10, 8);
    }

    graphics.generateTexture(key, 64, 64);
    graphics.destroy();
  }

  private createEnemyTexture(enemyType: EnemyType): void {
    const key = `enemy-${enemyType}`;
    if (this.textures.exists(key)) return;
    const graphics = this.make.graphics({ x: 0, y: 0 });
    const base = gameBalance.enemies[enemyType].color;
    const accent = enemyType === "runner" ? gamePalette.gold
      : enemyType === "spitter" ? gamePalette.arcane
        : enemyType === "elite" ? gamePalette.magic
          : enemyType === "brute" || enemyType === "boss" ? gamePalette.blood
            : 0x718766;

    graphics.fillStyle(0x08090d, 0.62).fillEllipse(32, 50, 42, 12);
    graphics.lineStyle(5, 0x17171e, 1);
    graphics.lineBetween(20, 33, 11, 45);
    graphics.lineBetween(44, 33, 53, 45);
    graphics.fillStyle(base, 1).fillRoundedRect(14, 22, 36, 31, enemyType === "boss" ? 7 : 12);
    graphics.fillStyle(accent, 0.95).fillRoundedRect(19, 27, 26, 22, 8);
    graphics.fillStyle(0x17171e, 1).fillCircle(32, 18, enemyType === "boss" ? 15 : 11);
    graphics.fillStyle(base, 1).fillCircle(32, 18, enemyType === "boss" ? 11 : 8);
    graphics.fillStyle(0xf1d8b7, 1).fillCircle(28, 19, 2).fillCircle(36, 19, 2);
    graphics.lineStyle(3, gamePalette.ink, 1);
    graphics.lineBetween(25, 25, 39, 25);

    if (enemyType === "brute" || enemyType === "boss") {
      graphics.fillStyle(gamePalette.ink, 1).fillTriangle(17, 29, 8, 17, 22, 21);
      graphics.fillStyle(gamePalette.ink, 1).fillTriangle(47, 29, 56, 17, 42, 21);
      graphics.lineStyle(4, gamePalette.gold, 0.9);
      graphics.lineBetween(23, 36, 41, 36);
    } else if (enemyType === "spitter") {
      graphics.fillStyle(0xc5f4ff, 1).fillCircle(48, 21, 5);
      graphics.lineStyle(2, gamePalette.arcane, 1).strokeCircle(48, 21, 8);
    } else if (enemyType === "elite") {
      graphics.lineStyle(3, gamePalette.gold, 1);
      graphics.lineBetween(24, 9, 32, 2);
      graphics.lineBetween(32, 2, 40, 9);
      graphics.fillStyle(gamePalette.gold, 1).fillCircle(32, 8, 3);
    } else if (enemyType === "runner") {
      graphics.lineStyle(3, gamePalette.gold, 1);
      graphics.lineBetween(20, 30, 8, 24);
      graphics.lineBetween(44, 30, 56, 24);
    } else {
      graphics.lineStyle(2, 0xe4e7ca, 1);
      graphics.lineBetween(27, 29, 32, 34);
      graphics.lineBetween(37, 29, 32, 34);
    }

    graphics.generateTexture(key, 64, 64);
    graphics.destroy();
  }

  private drawArena(): void {
    if (!this.textures.exists("arena-background")) {
      const graphics = this.make.graphics({ x: 0, y: 0 });
      graphics.fillStyle(gamePalette.background, 1).fillRect(0, 0, arenaConfig.width, arenaConfig.height);

      const tileSize = 112;
      for (let row = 0, y = 0; y < arenaConfig.height; row += 1, y += 84) {
        const offset = row % 2 === 0 ? 0 : tileSize / 2;
        for (let x = -tileSize; x < arenaConfig.width; x += tileSize) {
          const shade = (row * 13 + Math.floor((x + tileSize) / tileSize) * 7) % 4;
          const color = shade === 0 ? 0x302d37 : shade === 1 ? 0x292630 : 0x25242d;
          graphics.fillStyle(color, 1).fillRoundedRect(x + offset + 3, y + 3, tileSize - 6, 78, 5);
          graphics.lineStyle(1, 0x111218, 0.5).strokeRoundedRect(x + offset + 3, y + 3, tileSize - 6, 78, 5);
        }
      }

      const centerX = arenaConfig.width / 2;
      const centerY = arenaConfig.height / 2;
      graphics.fillStyle(0x111218, 0.7).fillCircle(centerX, centerY, 395);
      graphics.lineStyle(10, gamePalette.magic, 0.55).strokeCircle(centerX, centerY, 370);
      graphics.lineStyle(5, gamePalette.arcane, 0.65).strokeCircle(centerX, centerY, 330);
      graphics.lineStyle(3, gamePalette.gold, 0.5).strokeCircle(centerX, centerY, 245);
      graphics.lineStyle(2, gamePalette.arcane, 0.45).strokeCircle(centerX, centerY, 155);
      graphics.lineStyle(3, gamePalette.magic, 0.7);
      for (let index = 0; index < 12; index += 1) {
        const angle = (Math.PI * 2 * index) / 12;
        const inner = index % 2 === 0 ? 245 : 280;
        const outer = 326;
        graphics.lineBetween(
          centerX + Math.cos(angle) * inner,
          centerY + Math.sin(angle) * inner,
          centerX + Math.cos(angle) * outer,
          centerY + Math.sin(angle) * outer,
        );
      }
      graphics.lineStyle(2, gamePalette.gold, 0.45);
      graphics.strokeCircle(centerX, centerY, 90);
      graphics.strokeCircle(centerX, centerY, 58);
      graphics.lineBetween(centerX - 40, centerY, centerX + 40, centerY);
      graphics.lineBetween(centerX, centerY - 40, centerX, centerY + 40);

      const pillars = [
        [150, 150], [arenaConfig.width - 150, 150],
        [150, arenaConfig.height - 150], [arenaConfig.width - 150, arenaConfig.height - 150],
        [centerX, 100], [centerX, arenaConfig.height - 100],
      ];
      for (const [x, y] of pillars) {
        graphics.fillStyle(0x0b0c11, 0.7).fillRoundedRect(x - 53, y - 45, 106, 90, 12);
        graphics.fillStyle(0x292630, 1).fillRoundedRect(x - 42, y - 42, 84, 84, 10);
        graphics.lineStyle(4, gamePalette.arcane, 0.45).strokeRoundedRect(x - 33, y - 33, 66, 66, 8);
        graphics.fillStyle(gamePalette.gold, 0.22).fillCircle(x, y, 34);
        graphics.fillStyle(gamePalette.gold, 0.85).fillTriangle(x - 8, y + 12, x, y - 22, x + 8, y + 12);
      }

      graphics.lineStyle(12, gamePalette.ink, 0.95).strokeRect(8, 8, arenaConfig.width - 16, arenaConfig.height - 16);
      graphics.lineStyle(3, gamePalette.arcane, 0.7).strokeRect(24, 24, arenaConfig.width - 48, arenaConfig.height - 48);
      graphics.generateTexture("arena-background", arenaConfig.width, arenaConfig.height);
      graphics.destroy();
    }

    this.add.image(0, 0, "arena-background").setOrigin(0).setDepth(-2);
  }

  private createPools(): void {
    this.enemies = this.physics.add.group({ runChildUpdate: false });
    this.projectiles = this.physics.add.group({ runChildUpdate: false });
    this.enemyProjectiles = this.physics.add.group({ runChildUpdate: false });
    this.orbs = this.physics.add.group({ runChildUpdate: false });
    this.particles = this.add.particles(0, 0, "spark", {
      speed: { min: 30, max: 180 },
      scale: { start: 0.9, end: 0 },
      lifespan: 360,
      quantity: 8,
      frequency: -1,
      emitting: false,
    });
    this.particles.setDepth(4);
  }

  private createHud(): void {
    this.hud = this.add.container(0, 0).setScrollFactor(0).setDepth(20);
    this.healthBar = this.add.graphics();
    this.xpBar = this.add.graphics();
    this.hudText = this.add.text(24, 20, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "16px",
      color: "#e4e6ed",
      lineSpacing: 7,
    });
    this.secondaryHudText = this.add.text(24, 111, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "13px",
      color: "#a9a4b2",
      lineSpacing: 5,
    });
    const soundButton = this.add.text(0, 22, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "13px",
      color: "#e4e6ed",
      backgroundColor: "#292630",
      padding: { x: 10, y: 7 },
    }).setScrollFactor(0).setDepth(21).setInteractive({ useHandCursor: true });
    soundButton.on("pointerdown", () => this.toggleSound());
    const fullscreenButton = this.add.text(0, 22, "FULLSCREEN", {
      fontFamily: "Arial, sans-serif",
      fontSize: "13px",
      color: "#e4e6ed",
      backgroundColor: "#292630",
      padding: { x: 10, y: 7 },
    }).setScrollFactor(0).setDepth(21).setInteractive({ useHandCursor: true });
    fullscreenButton.on("pointerdown", () => this.scale.toggleFullscreen());
    const pauseButton = this.add.text(0, 22, "PAUSE  [ESC]", {
      fontFamily: "Arial, sans-serif",
      fontSize: "13px",
      color: "#e4e6ed",
      backgroundColor: "#292630",
      padding: { x: 10, y: 7 },
    }).setScrollFactor(0).setDepth(21).setInteractive({ useHandCursor: true });
    pauseButton.on("pointerdown", () => {
      if (this.mode === "playing") this.pause();
    });
    this.hud.add([this.healthBar, this.xpBar, this.hudText, this.secondaryHudText]);
    this.hud.setVisible(false);
    this.hudButtons = [soundButton, fullscreenButton, pauseButton];
  }

  private showMainMenu(): void {
    this.mode = "menu";
    this.hud.setVisible(false);
    for (const button of this.hudButtons) button.setVisible(false);
    this.showPanel("HORDE SURVIVOR", "Choose your survivor and enter the ritual arena.", 570, 620, (panel) => {
      panel.add(this.makeText(0, -178, `BEST  ${this.formatTime(this.savedData.bestSurvivalSeconds)}     WAVE  ${this.savedData.highestWave}`, 15, "#c69b61"));
      const classes: readonly { id: PlayerClass; label: string; detail: string }[] = [
        { id: "vanguard", label: "VANGUARD · MELEE", detail: "Wide cleave · high health" },
        { id: "ranger", label: "RANGER · RANGED", detail: "Auto split shot at the closest foe" },
        { id: "mage", label: "MAGE · CHAIN LIGHTNING", detail: "Arc lightning between nearby foes" },
      ];
      classes.forEach((choice, index) => {
        const selected = this.selectedClass === choice.id;
        this.addButton(
          panel,
          0,
          -111 + index * 68,
          `${selected ? "◆  " : ""}${choice.label}\n${choice.detail}`,
          () => {
            this.selectedClass = choice.id;
            this.player.setClass(choice.id);
            this.showMainMenu();
          },
          490,
          58,
        );
      });
      this.addButton(panel, 0, 112, "START SURVIVING", () => this.startRun(), 270);
      this.addButton(panel, 0, 178, this.savedData.soundEnabled ? "SOUND  ON" : "SOUND  OFF", () => {
        this.toggleSound();
        this.showMainMenu();
      }, 190);
      this.addButton(panel, 0, 242, "FULLSCREEN", () => this.scale.toggleFullscreen(), 190);
      panel.add(this.makeText(0, 290, "WASD / ARROWS MOVE  ·  AUTO ATTACK  ·  SHIFT DASH", 12, "#9fa2b2"));
    });
  }

  private startRun(): void {
    this.audio.unlock();
    this.removeModal();
    this.player.setClass(this.selectedClass);
    this.mode = "playing";
    this.hud.setVisible(true);
    for (const button of this.hudButtons) button.setVisible(true);
    this.wave = 1;
    this.kills = 0;
    this.survivalMs = 0;
    this.waveElapsedMs = 0;
    this.spawnElapsedMs = 0;
    this.hudElapsedMs = 0;
    this.nextShotAt = 0;
    this.player.health = this.player.stats.maxHealth;
    this.player.xp = 0;
    this.player.xpToNext = 30;
    this.player.level = 1;
    this.player.kills = 0;
    this.updateHud();
  }

  private updateAutoAttack(now: number): void {
    const isVanguard = this.player.classType === "vanguard";
    const targetRange = isVanguard
      ? this.player.stats.meleeRange
      : this.player.classType === "mage"
        ? this.player.stats.chainRange
        : (gameBalance.player.projectileSpeed * gameBalance.player.projectileLifetime) / 1000;
    const target = this.findNearestEnemy(targetRange, isVanguard);
    if (!target) return;
    const angle = Phaser.Math.Angle.Between(this.player.x, this.player.y, target.x, target.y);
    this.player.setRotation(angle);
    if (now < this.nextShotAt) return;

    this.nextShotAt = now + this.player.stats.attackInterval;
    if (this.player.classType === "vanguard") {
      this.performMeleeAttack(angle);
      return;
    }
    if (this.player.classType === "mage") {
      this.performChainLightning(angle);
      return;
    }

    const count = this.player.stats.projectileCount;
    const spread = 0.14;
    for (let index = 0; index < count; index += 1) {
      const shotAngle = angle + (index - (count - 1) / 2) * spread;
      const critical = Math.random() < this.player.stats.criticalChance;
      const damage = this.player.stats.damage * (critical ? 2 : 1);
      const shot = this.obtainProjectile(this.projectiles, "projectile");
      shot.fire(this.player.x, this.player.y, shotAngle, damage, now, critical);
    }
    this.audio.play(440, 0.035, 0.018);
  }

  private findNearestEnemy(maxDistance: number, includeEnemyRadius = false): Enemy | null {
    let nearest: Enemy | null = null;
    let nearestDistanceSquared = Number.POSITIVE_INFINITY;
    const children = this.enemies.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const enemy = children[index];
      if (!(enemy instanceof Enemy) || !enemy.active) continue;
      const dx = enemy.x - this.player.x;
      const dy = enemy.y - this.player.y;
      const distanceSquared = dx * dx + dy * dy;
      const enemyRange = maxDistance + (includeEnemyRadius ? gameBalance.enemies[enemy.type].radius : 0);
      if (distanceSquared >= enemyRange * enemyRange || distanceSquared >= nearestDistanceSquared) continue;
      nearest = enemy;
      nearestDistanceSquared = distanceSquared;
    }
    return nearest;
  }

  private performMeleeAttack(angle: number): void {
    const range = this.player.stats.meleeRange;
    const arc = this.add.graphics().setDepth(4);
    arc.fillStyle(gamePalette.gold, 0.26);
    arc.lineStyle(5, gamePalette.gold, 0.9);
    arc.beginPath();
    arc.moveTo(this.player.x, this.player.y);
    const steps = 18;
    for (let index = 0; index <= steps; index += 1) {
      const direction = angle - gameBalance.player.meleeAngleRadians
        + (gameBalance.player.meleeAngleRadians * 2 * index) / steps;
      arc.lineTo(this.player.x + Math.cos(direction) * range, this.player.y + Math.sin(direction) * range);
    }
    arc.closePath();
    arc.fillPath();
    arc.strokePath();
    this.tweens.add({ targets: arc, alpha: 0, duration: 150, onComplete: () => arc.destroy() });

    const children = this.enemies.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const enemy = children[index];
      if (!(enemy instanceof Enemy) || !enemy.active) continue;
      const distance = Phaser.Math.Distance.Between(this.player.x, this.player.y, enemy.x, enemy.y);
      const enemyAngle = Phaser.Math.Angle.Between(this.player.x, this.player.y, enemy.x, enemy.y);
      if (distance > range + gameBalance.enemies[enemy.type].radius
        || Math.abs(Phaser.Math.Angle.Wrap(enemyAngle - angle)) > gameBalance.player.meleeAngleRadians) continue;
      const critical = Math.random() < this.player.stats.criticalChance;
      this.damageEnemy(enemy, this.player.stats.damage * (critical ? 2 : 1), critical);
    }
    this.audio.play(180, 0.08, 0.045);
  }

  private performChainLightning(angle: number): void {
    const visited = new Set<Enemy>();
    const links: { x: number; y: number }[] = [{ x: this.player.x, y: this.player.y }];
    const children = this.enemies.getChildren();
    let fromX = this.player.x;
    let fromY = this.player.y;

    for (let hop = 0; hop < this.player.stats.chainTargets; hop += 1) {
      let nearest: Enemy | null = null;
      let nearestDistance = hop === 0 ? this.player.stats.chainRange : this.player.stats.chainJumpRange;
      for (let index = 0; index < children.length; index += 1) {
        const candidate = children[index];
        if (!(candidate instanceof Enemy) || !candidate.active || visited.has(candidate)) continue;
        const distance = Phaser.Math.Distance.Between(fromX, fromY, candidate.x, candidate.y);
        if (distance >= nearestDistance) continue;
        if (hop === 0) {
          const targetAngle = Phaser.Math.Angle.Between(this.player.x, this.player.y, candidate.x, candidate.y);
          if (Math.abs(Phaser.Math.Angle.Wrap(targetAngle - angle)) > 0.72) continue;
        }
        nearest = candidate;
        nearestDistance = distance;
      }
      if (!nearest) break;

      visited.add(nearest);
      links.push({ x: nearest.x, y: nearest.y });
      fromX = nearest.x;
      fromY = nearest.y;
      const critical = Math.random() < this.player.stats.criticalChance;
      this.damageEnemy(nearest, this.player.stats.damage * (critical ? 2 : 1), critical);
    }

    if (links.length === 1) {
      links.push({
        x: this.player.x + Math.cos(angle) * this.player.stats.chainRange,
        y: this.player.y + Math.sin(angle) * this.player.stats.chainRange,
      });
    }

    const lightning = this.add.graphics().setDepth(5);
    for (let link = 1; link < links.length; link += 1) {
      this.drawLightningSegment(lightning, links[link - 1], links[link]);
    }
    this.tweens.add({ targets: lightning, alpha: 0, duration: 180, onComplete: () => lightning.destroy() });
    this.audio.play(740, 0.12, 0.045);
  }

  private drawLightningSegment(
    graphics: Phaser.GameObjects.Graphics,
    start: { x: number; y: number },
    end: { x: number; y: number },
  ): void {
    const points: { x: number; y: number }[] = [start];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy) || 1;
    for (let index = 1; index < 7; index += 1) {
      const progress = index / 7;
      const offset = (Math.random() - 0.5) * 28;
      points.push({
        x: start.x + dx * progress - (dy / length) * offset,
        y: start.y + dy * progress + (dx / length) * offset,
      });
    }
    points.push(end);
    for (let pass = 0; pass < 2; pass += 1) {
      graphics.lineStyle(pass === 0 ? 11 : 3, pass === 0 ? gamePalette.arcane : 0xe7fbff, pass === 0 ? 0.45 : 1);
      for (let index = 1; index < points.length; index += 1) {
        graphics.lineBetween(points[index - 1].x, points[index - 1].y, points[index].x, points[index].y);
      }
    }
    this.particles.explode(4, end.x, end.y);
  }

  private obtainProjectile(group: Phaser.Physics.Arcade.Group, texture: string): Projectile {
    let projectile = group.getFirstDead(false) as Projectile | null;
    if (!projectile) {
      projectile = new Projectile(this, texture);
      group.add(projectile);
    }
    return projectile;
  }

  private obtainEnemy(): Enemy | null {
    let enemy = this.enemies.getFirstDead(false) as Enemy | null;
    if (!enemy) {
      if (this.enemies.getLength() >= gameBalance.waves.maxEnemies) return null;
      enemy = new Enemy(this);
      this.enemies.add(enemy);
    }
    return enemy;
  }

  private obtainOrb(): ExperienceOrb | null {
    let orb = this.orbs.getFirstDead(false) as ExperienceOrb | null;
    if (!orb) {
      if (this.orbs.getLength() >= 500) return null;
      orb = new ExperienceOrb(this);
      this.orbs.add(orb);
    }
    return orb;
  }

  private spawnEnemy(type: EnemyType): void {
    const enemy = this.obtainEnemy();
    if (!enemy) return;
    const position = this.getSpawnPosition();
    if (!position) return;
    enemy.spawn(type, position.x, position.y, this.wave, this.time.now);
  }

  private getSpawnPosition(): Phaser.Math.Vector2 | null {
    const minDistance = gameBalance.waves.safeSpawnDistance;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const angle = Math.random() * Math.PI * 2;
      const distance = minDistance + Math.random() * 260;
      const x = Phaser.Math.Clamp(this.player.x + Math.cos(angle) * distance, 55, arenaConfig.width - 55);
      const y = Phaser.Math.Clamp(this.player.y + Math.sin(angle) * distance, 55, arenaConfig.height - 55);
      if (Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) >= minDistance * 0.72) {
        return new Phaser.Math.Vector2(x, y);
      }
    }
    return null;
  }

  private chooseEnemyType(): EnemyType {
    const composition = enemyCompositions[Math.min(this.wave - 1, enemyCompositions.length - 1)];
    if (this.wave >= 3 && Math.random() < 0.07) return "elite";
    return composition[Phaser.Math.Between(0, composition.length - 1)];
  }

  private updateEnemies(now: number): void {
    const children = this.enemies.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const object = children[index];
      if (!(object instanceof Enemy) || !object.active) continue;
      const attacked = object.pursue(this.player, now);
      if (!attacked) continue;
      if (object.type === "spitter") {
        const angle = Phaser.Math.Angle.Between(object.x, object.y, this.player.x, this.player.y);
        const shot = this.obtainProjectile(this.enemyProjectiles, "projectile");
        shot.fire(object.x, object.y, angle, object.damage, now, false, 340, 1700);
        shot.setTint(0x87d9ff);
      } else {
        this.damagePlayer(object.damage);
      }
    }
  }

  private updateProjectiles(now: number): void {
    this.expireProjectiles(this.projectiles, now);
    this.expireProjectiles(this.enemyProjectiles, now);
  }

  private expireProjectiles(group: Phaser.Physics.Arcade.Group, now: number): void {
    const children = group.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const object = children[index];
      if (object instanceof Projectile && object.active && now >= object.expiresAt) object.deactivate();
    }
  }

  private onPlayerProjectileHit(shotObject: PhysicsObject, enemyObject: PhysicsObject): void {
    if (!(shotObject instanceof Projectile) || !(enemyObject instanceof Enemy)) return;
    if (!shotObject.active || !enemyObject.active) return;
    this.damageEnemy(enemyObject, shotObject.damage, shotObject.critical);
    shotObject.deactivate();
  }

  private damageEnemy(enemy: Enemy, damage: number, critical: boolean): void {
    if (!enemy.active) return;
    enemy.health -= damage;
    this.showFloatingText(
      enemy.x,
      enemy.y - 20,
      `${Math.round(damage)}${critical ? "!" : ""}`,
      critical ? "#f0d7a8" : "#e4e6ed",
    );
    enemy.setTint(0xffffff);
    this.time.delayedCall(70, () => {
      if (enemy.active) enemy.clearTint();
    });
    if (enemy.health <= 0) this.killEnemy(enemy);
  }

  private onEnemyProjectileHit(shotObject: PhysicsObject): void {
    if (!(shotObject instanceof Projectile) || !shotObject.active) return;
    shotObject.deactivate();
    this.damagePlayer(shotObject.damage);
  }

  private damagePlayer(amount: number): void {
    if (!this.player.takeDamage(amount, this.time.now)) return;
    this.cameras.main.shake(120, 0.006);
    this.audio.play(115, 0.16, 0.06);
    this.showFloatingText(this.player.x, this.player.y - 30, `-${Math.round(amount)}`, "#a63e46");
    if (this.player.health <= 0) this.endRun();
  }

  private killEnemy(enemy: Enemy): void {
    const x = enemy.x;
    const y = enemy.y;
    const reward = enemy.reward;
    this.player.kills += 1;
    this.kills += 1;
    this.particles.explode(enemy.type === "boss" ? 36 : 10, x, y);
    this.audio.play(enemy.type === "boss" ? 180 : 260, 0.09, 0.035);
    const orb = this.obtainOrb();
    if (orb) orb.spawn(x, y, reward);
    enemy.deactivate();
    if (enemy.type === "boss") this.showAnnouncement("BOSS DEFEATED", "#9dffd8");
  }

  private updateOrbAttraction(): void {
    const pickupRadius = gameBalance.player.pickupRadius;
    const children = this.orbs.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const object = children[index];
      if (!(object instanceof ExperienceOrb) || !object.active) continue;
      const distance = Phaser.Math.Distance.Between(object.x, object.y, this.player.x, this.player.y);
      if (distance < pickupRadius) {
        this.physics.moveToObject(object, this.player, 220 + (pickupRadius - distance) * 1.1);
      }
    }
  }

  private collectOrb(orbObject: PhysicsObject): void {
    if (!(orbObject instanceof ExperienceOrb) || !orbObject.active || this.mode !== "playing") return;
    const levels = this.player.addExperience(orbObject.value);
    orbObject.deactivate();
    this.audio.play(700, 0.06, 0.025);
    if (levels > 0) {
      this.pendingUpgradeChoices += levels;
      this.showUpgradeSelection();
    }
  }

  private showUpgradeSelection(): void {
    this.mode = "upgrading";
    this.physics.world.pause();
    const choices = chooseUpgrades(Math.random, this.player.classType);
    this.showPanel("LEVEL UP", `Level ${this.player.level}  •  choose an upgrade`, 500, 480, (panel) => {
      choices.forEach((id, index) => {
        const upgrade = gameBalance.upgrades[id];
        this.addButton(panel, 0, -62 + index * 104, `${upgrade.label}\n${upgrade.description}`, () => {
          applyUpgrade(id, this.player.stats);
          if (id === "health") this.player.health = Math.min(this.player.stats.maxHealth, this.player.health + upgrade.value);
          this.pendingUpgradeChoices -= 1;
          if (this.pendingUpgradeChoices > 0) this.showUpgradeSelection();
          else {
            this.removeModal();
            this.physics.world.resume();
            this.mode = "playing";
          }
          this.updateHud();
        }, 400, 76);
      });
    });
  }

  private advanceWave(): void {
    this.wave += 1;
    this.waveElapsedMs -= gameBalance.waves.durationMs;
    this.showAnnouncement(`WAVE ${this.wave}`, "#e4f7ff");
    if (this.wave % 5 === 0) {
      this.spawnEnemy("boss");
      this.showAnnouncement(`BOSS WAVE ${this.wave}`, "#ff8ba0");
    } else if (this.wave % 3 === 0) {
      this.spawnEnemy("elite");
    }
  }

  private pause(): void {
    this.mode = "paused";
    this.physics.world.pause();
    this.showPanel("PAUSED", "Take a breath. The horde can wait.", 430, 330, (panel) => {
      this.addButton(panel, 0, 15, "RESUME", () => this.resume(), 250);
      this.addButton(panel, 0, 82, this.audio.enabled ? "SOUND  ON" : "SOUND  OFF", () => {
        this.toggleSound();
        this.pause();
      }, 210);
      this.addButton(panel, 0, 149, "MAIN MENU", () => this.scene.restart(), 210);
    });
  }

  private resume(): void {
    this.removeModal();
    this.physics.world.resume();
    this.mode = "playing";
  }

  private endRun(): void {
    if (this.mode === "gameover") return;
    this.mode = "gameover";
    this.physics.world.pause();
    const seconds = Math.floor(this.survivalMs / 1000);
    this.savedData.bestSurvivalSeconds = Math.max(this.savedData.bestSurvivalSeconds, seconds);
    this.savedData.highestWave = Math.max(this.savedData.highestWave, this.wave);
    this.saveManager.save(this.savedData);
    this.showPanel("RUN OVER", `Survived ${this.formatTime(seconds)}  •  Wave ${this.wave}\nEnemies defeated: ${this.kills}`, 460, 360, (panel) => {
      this.addButton(panel, 0, 50, "PLAY AGAIN", () => this.scene.restart(), 250);
      this.addButton(panel, 0, 120, "MAIN MENU", () => this.scene.restart(), 210);
    });
  }

  private updateHud(): void {
    if (!this.hud || !this.player) return;
    const width = Math.min(290, this.scale.width * 0.42);
    this.hudText.setText(`${this.player.classType.toUpperCase()}   •   WAVE ${this.wave}   •   LV ${this.player.level}   •   ${this.formatTime(Math.floor(this.survivalMs / 1000))}`);
    this.secondaryHudText.setText(`♥ ${Math.ceil(this.player.health)} / ${this.player.stats.maxHealth}    ☠ ${this.kills}    SHIFT ${this.player.isDashReady(this.time.now) ? "READY" : "RECHARGING"}`);
    this.healthBar.clear();
    this.healthBar.fillStyle(gamePalette.stone, 0.95).fillRoundedRect(24, 67, width, 15, 7);
    this.healthBar.fillStyle(gamePalette.blood, 1).fillRoundedRect(24, 67, width * Phaser.Math.Clamp(this.player.health / this.player.stats.maxHealth, 0, 1), 15, 7);
    this.xpBar.clear();
    this.xpBar.fillStyle(gamePalette.stone, 0.95).fillRoundedRect(24, 91, width, 9, 4);
    this.xpBar.fillStyle(gamePalette.arcane, 1).fillRoundedRect(24, 91, width * Phaser.Math.Clamp(this.player.xp / this.player.xpToNext, 0, 1), 9, 4);

    let x = this.scale.width - 20;
    for (let index = this.hudButtons.length - 1; index >= 0; index -= 1) {
      const button = this.hudButtons[index];
      button.setPosition(x, 20).setOrigin(1, 0);
      x -= button.width + 9;
    }
    const sound = this.hudButtons[0];
    sound.setText(this.audio.enabled ? "SOUND ON" : "SOUND OFF");
  }

  private toggleSound(): void {
    this.audio.enabled = !this.audio.enabled;
    this.savedData.soundEnabled = this.audio.enabled;
    this.saveManager.save(this.savedData);
    if (this.audio.enabled) this.audio.unlock();
    this.updateHud();
  }

  private showPanel(
    title: string,
    subtitle: string,
    panelWidth: number,
    panelHeight: number,
    build: (panel: Phaser.GameObjects.Container) => void,
  ): void {
    this.removeModal();
    const { width, height } = this.scale;
    const panel = this.add.container(width / 2, height / 2).setScrollFactor(0).setDepth(100);
    this.modal = panel;
    panel.add(this.add.rectangle(0, 0, width * 2, height * 2, gamePalette.background, 0.84));
    const card = this.add.rectangle(0, 0, panelWidth, panelHeight, gamePalette.ink, 0.98)
      .setStrokeStyle(2, gamePalette.arcane, 0.9);
    panel.add(card);
    panel.add(this.makeText(0, -panelHeight / 2 + 42, title, 30, "#e4e6ed"));
    panel.add(this.makeText(0, -panelHeight / 2 + 86, subtitle, 15, "#a9a4b2"));
    build(panel);
    this.onResize();
  }

  private makeText(x: number, y: number, text: string, size: number, color: string): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, {
      fontFamily: "Arial, sans-serif",
      fontSize: `${size}px`,
      color,
      align: "center",
      lineSpacing: 8,
      wordWrap: { width: 440 },
    }).setOrigin(0.5);
  }

  private addButton(
    panel: Phaser.GameObjects.Container,
    x: number,
    y: number,
    label: string,
    onClick: () => void,
    width = 300,
    height = 55,
  ): void {
    const buttonX = panel.x + x;
    const buttonY = panel.y + y;
    const background = this.add.rectangle(buttonX, buttonY, width, height, gamePalette.stone, 1)
      .setStrokeStyle(1, gamePalette.magic, 1)
      .setScrollFactor(0)
      .setDepth(101)
      .setInteractive({ useHandCursor: true });
    const text = this.makeText(buttonX, buttonY, label, 15, "#e4e6ed")
      .setScrollFactor(0)
      .setDepth(102);
    background.on("pointerover", () => background.setFillStyle(gamePalette.magic));
    background.on("pointerout", () => background.setFillStyle(gamePalette.stone));
    background.on("pointerdown", onClick);
    this.modalButtons.push(
      { object: background, offsetX: x, offsetY: y },
      { object: text, offsetX: x, offsetY: y },
    );
  }

  private removeModal(): void {
    this.modal?.destroy(true);
    this.modal = null;
    for (const button of this.modalButtons) button.object.destroy();
    this.modalButtons = [];
  }

  private showFloatingText(x: number, y: number, value: string, color: string): void {
    const text = this.add.text(x, y, value, {
      fontFamily: "Arial, sans-serif",
      fontSize: "15px",
      color,
      stroke: "#111218",
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(10);
    this.tweens.add({
      targets: text,
      y: y - 34,
      alpha: 0,
      duration: 520,
      onComplete: () => text.destroy(),
    });
  }

  private showAnnouncement(message: string, color: string): void {
    const text = this.add.text(this.scale.width / 2, this.scale.height * 0.28, message, {
      fontFamily: "Arial, sans-serif",
      fontSize: "30px",
      color,
      stroke: "#111218",
      strokeThickness: 5,
    }).setOrigin(0.5).setScrollFactor(0).setDepth(30).setAlpha(0);
    this.tweens.add({
      targets: text,
      alpha: 1,
      y: text.y - 12,
      duration: 220,
      yoyo: true,
      hold: 800,
      onComplete: () => text.destroy(),
    });
  }

  private onResize(): void {
    const { width, height } = this.scale;
    if (this.modal) {
      this.modal.setPosition(width / 2, height / 2);
      for (const button of this.modalButtons) {
        button.object.setPosition(width / 2 + button.offsetX, height / 2 + button.offsetY);
      }
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.repeat) return;
    if ((event.key === "Escape" || event.code === "Escape") && (this.mode === "playing" || this.mode === "paused")) {
      this.togglePause();
    } else if (event.code === "Enter" && this.mode === "menu") {
      this.startRun();
    }
  }

  private togglePause(): void {
    if (this.mode === "playing") this.pause();
    else if (this.mode === "paused") this.resume();
  }

  private onShutdown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.input.keyboard?.off("keydown", this.onKeyDown, this);
    this.audio.dispose();
  }

  private formatTime(seconds: number): string {
    const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
    const remainder = (seconds % 60).toString().padStart(2, "0");
    return `${minutes}:${remainder}`;
  }
}
