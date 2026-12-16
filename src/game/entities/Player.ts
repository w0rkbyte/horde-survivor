import Phaser from "phaser";
import { arenaConfig, gameBalance } from "../config/balance";
import { getMovementVector, type MovementInput } from "../systems/movement";
import { awardExperience } from "../systems/progression";
import type { PlayerClass, PlayerStats } from "../types/gameTypes";

export interface PlayerInput extends MovementInput {
  readonly dash: boolean;
}

export class Player extends Phaser.Physics.Arcade.Sprite {
  readonly stats: PlayerStats;
  classType: PlayerClass;
  health: number = gameBalance.player.health;
  kills = 0;
  level = 1;
  xp = 0;
  xpToNext = 30;
  private invulnerableUntil = 0;
  private dashUntil = 0;
  private dashReadyAt = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, classType: PlayerClass = "ranger") {
    super(scene, x, y, `player-${classType}`);
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(2);
    this.setCircle(arenaConfig.playerRadius, 14, 14);
    this.setCollideWorldBounds(true);
    this.setDamping(true);
    this.setDrag(0.88);
    this.stats = {
      maxHealth: 0,
      damage: 0,
      attackInterval: 0,
      moveSpeed: 0,
      criticalChance: 0.06,
      armor: 0,
      projectileCount: 0,
      xpMultiplier: 1,
      meleeRange: 0,
      chainTargets: 0,
      chainRange: 0,
      chainJumpRange: 0,
    };
    this.classType = classType;
    this.setClass(classType);
  }

  setClass(classType: PlayerClass): void {
    const config = gameBalance.player.classes[classType];
    this.classType = classType;
    this.stats.maxHealth = config.health;
    this.stats.damage = config.damage;
    this.stats.attackInterval = config.attackInterval;
    this.stats.moveSpeed = config.speed;
    this.stats.projectileCount = config.projectileCount;
    this.stats.meleeRange = config.meleeRange;
    this.stats.chainTargets = config.chainTargets;
    this.stats.chainRange = config.chainRange;
    this.stats.chainJumpRange = config.chainJumpRange;
    this.health = config.health;
    this.setTexture(`player-${classType}`);
    this.setMaxVelocity(config.speed);
  }

  updateMovement(input: PlayerInput, now: number): void {
    const direction = getMovementVector(input);
    if (input.dash && now >= this.dashReadyAt && (direction.x !== 0 || direction.y !== 0)) {
      this.dashUntil = now + gameBalance.player.dashDuration;
      this.dashReadyAt = now + gameBalance.player.dashCooldown;
      this.invulnerableUntil = Math.max(this.invulnerableUntil, this.dashUntil);
      this.setVelocity(direction.x * gameBalance.player.dashSpeed, direction.y * gameBalance.player.dashSpeed);
    }

    if (now < this.dashUntil) return;

    this.setMaxVelocity(this.stats.moveSpeed);
    if (direction.x === 0 && direction.y === 0) {
      this.setAcceleration(0, 0);
    } else {
      this.setAcceleration(direction.x * this.stats.moveSpeed * 8, direction.y * this.stats.moveSpeed * 8);
    }
  }

  takeDamage(amount: number, now: number): boolean {
    if (now < this.invulnerableUntil || amount <= 0) return false;
    this.health = Math.max(0, this.health - Math.max(1, amount * (1 - this.stats.armor)));
    this.invulnerableUntil = now + gameBalance.player.invulnerabilityMs;
    this.setTint(0xffd5d7);
    this.scene.time.delayedCall(120, () => {
      if (this.active) this.clearTint();
    });
    return true;
  }

  addExperience(amount: number): number {
    return awardExperience(this, amount, this.stats.xpMultiplier);
  }

  isInvulnerable(now: number): boolean {
    return now < this.invulnerableUntil;
  }

  isDashReady(now: number): boolean {
    return now >= this.dashReadyAt;
  }
}
