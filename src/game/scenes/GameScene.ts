import Phaser from "phaser";
import { arenaConfig, gameBalance, gamePalette } from "../config/balance";
import { Enemy } from "../entities/Enemy";
import { ExperienceOrb } from "../entities/ExperienceOrb";
import { HeartPickup } from "../entities/HeartPickup";
import { Player, type PlayerInput } from "../entities/Player";
import { Projectile } from "../entities/Projectile";
import { ThreeWorldView } from "../entities/ThreeWorldView";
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

export class GameScene extends Phaser.Scene {
  private player!: Player;
  private world3d!: ThreeWorldView;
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
  private hearts!: Phaser.Physics.Arcade.Group;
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
  private heartSpawnElapsedMs = 0;
  private nextShotAt = 0;
  private pointerStartedInGame = false;
  private pointerShotFired = false;
  private pendingUpgradeChoices = 0;
  private hudElapsedMs = 0;

  constructor() {
    super("game");
  }

  create(): void {
    this.savedData = this.saveManager.load();
    this.audio.enabled = this.savedData.soundEnabled;
    this.physics.world.setBounds(0, 0, arenaConfig.width, arenaConfig.height);
    this.createPools();

    this.player = new Player(this, arenaConfig.width / 2, arenaConfig.height / 2, this.selectedClass);
    this.world3d = new ThreeWorldView(this, this.player, {
      enemies: this.enemies,
      projectiles: this.projectiles,
      enemyProjectiles: this.enemyProjectiles,
      orbs: this.orbs,
      hearts: this.hearts,
    });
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
    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.input.on(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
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
    this.physics.add.overlap(this.hearts, this.player, (_player, heart) => {
      this.collectHeart(heart);
    });
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown, this);
    this.showMainMenu();
    this.onResize();
  }

  update(_time: number, delta: number): void {
    this.world3d.update(delta);
    if (this.mode !== "playing") {
      return;
    }

    const now = this.time.now;
    const input: PlayerInput = {
      left: this.cursors.left.isDown || this.movementKeys.a.isDown,
      right: this.cursors.right.isDown || this.movementKeys.d.isDown,
      up: this.cursors.up.isDown || this.movementKeys.w.isDown
        || (this.input.activePointer.leftButtonDown() && this.input.activePointer.rightButtonDown()),
      down: this.cursors.down.isDown || this.movementKeys.s.isDown,
      dash: Phaser.Input.Keyboard.JustDown(this.dashKey),
    };
    this.player.updateMovement(input, now, this.world3d.getCameraYaw());
    this.updateAim();
    const pointer = this.input.activePointer;
    if (this.pointerStartedInGame && pointer.leftButtonDown() && !pointer.rightButtonDown()
      && !this.world3d.isCameraDragging()) {
      const aimAngle = this.world3d.getAimAngle(pointer.x, pointer.y);
      if (aimAngle !== null && this.performManualAttack(aimAngle, now)) this.pointerShotFired = true;
    }

    this.survivalMs += delta;
    this.waveElapsedMs += delta;
    this.spawnElapsedMs += delta;
    this.heartSpawnElapsedMs += delta;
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
    if (this.heartSpawnElapsedMs >= gameBalance.pickups.heartSpawnIntervalMs) {
      this.heartSpawnElapsedMs -= gameBalance.pickups.heartSpawnIntervalMs;
      this.spawnHeartPickup();
    }

    this.updateEnemies(now);
    this.updateProjectiles(now);
    this.updateOrbAttraction();
    this.updateHeartPickups(now);
    if (this.hudElapsedMs >= 100) {
      this.hudElapsedMs %= 100;
      this.updateHud();
    }
  }

  private createPools(): void {
    this.enemies = this.physics.add.group({ runChildUpdate: false });
    this.projectiles = this.physics.add.group({ runChildUpdate: false });
    this.enemyProjectiles = this.physics.add.group({ runChildUpdate: false });
    this.orbs = this.physics.add.group({ runChildUpdate: false });
    this.hearts = this.physics.add.group({ runChildUpdate: false });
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
    this.showPanel("HORDE SURVIVOR", "Choose your survivor and defend the ruined castle courtyard.", 570, 660, (panel) => {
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
            this.world3d.setPlayerClass(choice.id);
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
      panel.add(this.makeText(
        0,
        295,
        "WASD / ARROWS MOVE & TURN · HOLD LEFT-CLICK TO FIRE · SHIFT DASH\nDRAG TO ORBIT; BOTH MOUSE BUTTONS MOVE FORWARD",
        12,
        "#9fa2b2",
      ));
    });
  }

  private startRun(): void {
    this.audio.unlock();
    this.removeModal();
    this.player.setClass(this.selectedClass);
    this.world3d.setPlayerClass(this.selectedClass);
    this.mode = "playing";
    this.hud.setVisible(true);
    for (const button of this.hudButtons) button.setVisible(true);
    this.wave = 1;
    this.kills = 0;
    this.survivalMs = 0;
    this.waveElapsedMs = 0;
    this.spawnElapsedMs = 0;
    this.heartSpawnElapsedMs = 0;
    this.hudElapsedMs = 0;
    this.nextShotAt = 0;
    this.player.health = this.player.stats.maxHealth;
    this.player.xp = 0;
    this.player.xpToNext = 30;
    this.player.level = 1;
    this.player.kills = 0;
    this.updateHud();
  }

  private updateAim(): void {
    const pointer = this.input.activePointer;
    const angle = this.world3d.getAimAngle(pointer.x, pointer.y);
    if (angle !== null) this.world3d.setFacingAngle(angle);
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (pointer.leftButtonDown() && !pointer.rightButtonDown()) this.pointerShotFired = false;
    this.pointerStartedInGame = this.mode === "playing" && !this.isPointerOverHud(pointer);
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    const startedInGame = this.pointerStartedInGame;
    const shotFiredDuringHold = this.pointerShotFired;
    if (pointer.leftButtonReleased()) {
      this.pointerStartedInGame = false;
      this.pointerShotFired = false;
    }
    const cameraDragged = this.world3d.consumeCameraDrag();
    if (!startedInGame || shotFiredDuringHold || !pointer.leftButtonReleased() || pointer.rightButtonDown() || cameraDragged
      || this.mode !== "playing" || this.isPointerOverHud(pointer)) {
      return;
    }

    const angle = this.world3d.getAimAngle(pointer.x, pointer.y);
    if (angle !== null) this.performManualAttack(angle, this.time.now);
  }

  private isPointerOverHud(pointer: Phaser.Input.Pointer): boolean {
    for (const button of this.hudButtons) {
      if (!button.visible) continue;
      if (Phaser.Geom.Rectangle.Contains(button.getBounds(), pointer.x, pointer.y)) return true;
    }
    return false;
  }

  private performManualAttack(angle: number, now: number): boolean {
    this.world3d.setFacingAngle(angle);
    if (now < this.nextShotAt) return false;

    this.nextShotAt = now + this.player.stats.attackInterval;
    this.world3d.playAttack();
    if (this.player.classType === "vanguard") {
      this.performMeleeAttack(angle);
      return true;
    }
    if (this.player.classType === "mage") {
      this.performChainLightning(angle);
      return true;
    }

    const count = this.player.stats.projectileCount;
    const spread = 0.14;
    for (let index = 0; index < count; index += 1) {
      const shotAngle = angle + (index - (count - 1) / 2) * spread;
      const critical = Math.random() < this.player.stats.criticalChance;
      const damage = this.player.stats.damage * (critical ? 2 : 1);
      const shot = this.obtainProjectile(this.projectiles);
      shot.fire(this.player.x, this.player.y, shotAngle, damage, now, critical);
    }
    this.audio.play(440, 0.035, 0.018);
    return true;
  }

  private performMeleeAttack(angle: number): void {
    const range = this.player.stats.meleeRange;
    this.world3d.playMeleeSlash(
      this.player.x,
      this.player.y,
      angle,
      range,
      gameBalance.player.meleeAngleRadians,
    );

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

    this.world3d.playChainLightning(links);
    this.audio.play(740, 0.12, 0.045);
  }

  private obtainProjectile(group: Phaser.Physics.Arcade.Group): Projectile {
    let projectile = group.getFirstDead(false) as Projectile | null;
    if (!projectile) {
      projectile = new Projectile(this);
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

  private spawnHeartPickup(): void {
    let activeCount = 0;
    const children = this.hearts.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (child instanceof HeartPickup && child.active) activeCount += 1;
    }
    if (activeCount >= gameBalance.pickups.maxHearts) return;

    const position = this.getHeartSpawnPosition();
    if (!position) return;
    let heart = this.hearts.getFirstDead(false) as HeartPickup | null;
    if (!heart) {
      heart = new HeartPickup(this);
      this.hearts.add(heart);
    }
    heart.spawn(
      position.x,
      position.y,
      this.player.stats.maxHealth * gameBalance.pickups.heartHealingFraction,
      this.time.now + gameBalance.pickups.heartLifetimeMs,
    );
  }

  private getHeartSpawnPosition(): Phaser.Math.Vector2 | null {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Phaser.Math.FloatBetween(
        gameBalance.pickups.heartMinSpawnDistance,
        gameBalance.pickups.heartMaxSpawnDistance,
      );
      const x = Phaser.Math.Clamp(this.player.x + Math.cos(angle) * distance, 70, arenaConfig.width - 70);
      const y = Phaser.Math.Clamp(this.player.y + Math.sin(angle) * distance, 70, arenaConfig.height - 70);
      if (Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) >= gameBalance.pickups.heartMinSpawnDistance * 0.7) {
        return new Phaser.Math.Vector2(x, y);
      }
    }
    return null;
  }

  private updateHeartPickups(now: number): void {
    const children = this.hearts.getChildren();
    for (let index = 0; index < children.length; index += 1) {
      const heart = children[index];
      if (heart instanceof HeartPickup && heart.active && now >= heart.expiresAt) heart.deactivate();
    }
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
        const shot = this.obtainProjectile(this.enemyProjectiles);
        shot.fire(object.x, object.y, angle, object.damage, now, false, 340, 1700);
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
    const combat = gameBalance.combat;
    const enemyHeight = Math.max(
      58,
      gameBalance.enemies[enemy.type].radius * (enemy.type === "boss" ? 3 : 2.7),
    );
    enemy.hitFlashUntil = this.time.now
      + (critical ? combat.criticalHitFlashDurationMs : combat.hitFlashDurationMs);
    enemy.hitScale = critical ? 1.28 : 1.14;
    enemy.applyKnockbackFrom(
      this.player.x,
      this.player.y,
      this.time.now,
      critical ? combat.criticalKnockbackSpeed : combat.knockbackSpeed,
      critical ? combat.criticalKnockbackDurationMs : combat.knockbackDurationMs,
    );
    this.world3d.showFloatingText(
      enemy.x,
      enemy.y,
      enemyHeight + 20,
      `${critical ? "CRIT! " : ""}${Math.round(damage)}`,
      critical ? "#ffdc68" : "#f4f7ff",
      critical,
    );
    this.world3d.spawnImpactBurst(
      enemy.x,
      enemy.y,
      critical ? 0xffd36a : 0x9fe5ff,
      critical ? combat.criticalHitParticles : combat.hitParticles,
      enemyHeight * 0.52,
    );
    if (enemy.health <= 0) this.killEnemy(enemy);
  }

  private onEnemyProjectileHit(shotObject: PhysicsObject): void {
    if (!(shotObject instanceof Projectile) || !shotObject.active) return;
    shotObject.deactivate();
    this.damagePlayer(shotObject.damage);
  }

  private damagePlayer(amount: number): void {
    if (!this.player.takeDamage(amount, this.time.now)) return;
    this.world3d.spawnImpactBurst(this.player.x, this.player.y, 0xa63e46, 14, 42);
    this.world3d.shakeCamera(0.6);
    this.audio.play(115, 0.16, 0.06);
    this.world3d.showFloatingText(this.player.x, this.player.y, 58, `-${Math.round(amount)}`, "#ff7180");
    if (this.player.health <= 0) this.endRun();
  }

  private killEnemy(enemy: Enemy): void {
    const x = enemy.x;
    const y = enemy.y;
    const reward = enemy.reward;
    this.player.kills += 1;
    this.kills += 1;
    this.world3d.spawnImpactBurst(
      x,
      y,
      enemy.type === "boss" ? 0xffb34f : 0xff8d62,
      enemy.type === "boss" ? 48 : 22,
      Math.max(30, gameBalance.enemies[enemy.type].radius * 1.8),
    );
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
    this.world3d.spawnImpactBurst(orbObject.x, orbObject.y, 0xf2d6a5, 6, 18);
    orbObject.deactivate();
    this.audio.play(700, 0.06, 0.025);
    if (levels > 0) {
      this.pendingUpgradeChoices += levels;
      this.showUpgradeSelection();
    }
  }

  private collectHeart(heartObject: PhysicsObject): void {
    if (!(heartObject instanceof HeartPickup) || !heartObject.active || this.mode !== "playing") return;
    const restored = this.player.restoreHealth(heartObject.healingAmount);
    if (restored <= 0) return;

    const { x, y } = heartObject;
    heartObject.deactivate();
    this.world3d.spawnImpactBurst(x, y, 0xff6381, 16, 36);
    this.audio.play(880, 0.12, 0.04);
    this.world3d.showFloatingText(x, y, 52, `+${Math.round(restored)} HP`, "#ff8299");
    this.updateHud();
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
    this.showPanel("PAUSED", "Take a breath. The horde can wait.", 430, 370, (panel) => {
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
    this.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.input.off(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    this.input.keyboard?.off("keydown", this.onKeyDown, this);
    this.world3d.dispose();
    this.audio.dispose();
  }

  private formatTime(seconds: number): string {
    const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
    const remainder = (seconds % 60).toString().padStart(2, "0");
    return `${minutes}:${remainder}`;
  }
}
