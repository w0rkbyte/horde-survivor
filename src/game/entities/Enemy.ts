import Phaser from "phaser";
import { gameBalance } from "../config/balance";
import type { EnemyType } from "../types/gameTypes";

export class Enemy extends Phaser.Physics.Arcade.Sprite {
  type: EnemyType = "zombie";
  health = 1;
  damage = 1;
  speed = 1;
  attackRange = 1;
  attackCooldown = 1;
  reward = 1;
  nextAttackAt = 0;
  knockbackUntil = 0;
  hitFlashUntil = 0;
  hitScale = 1;
  private knockbackVelocityX = 0;
  private knockbackVelocityY = 0;

  constructor(scene: Phaser.Scene) {
    super(scene, -100, -100, "__WHITE");
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setActive(false).setVisible(false).setDepth(1);
    this.setCircle(22, 10, 10);
    this.setCollideWorldBounds(true);
    this.setDamping(true);
    this.setDrag(0.9);
  }

  spawn(type: EnemyType, x: number, y: number, wave: number, now: number): void {
    const config = gameBalance.enemies[type];
    this.type = type;
    this.health = config.health * (1 + (wave - 1) * gameBalance.waves.healthPerWave);
    this.damage = config.damage * (1 + (wave - 1) * gameBalance.waves.damagePerWave);
    this.speed = config.speed * (1 + (wave - 1) * gameBalance.waves.speedPerWave);
    this.attackRange = config.range;
    this.attackCooldown = config.cooldown;
    this.reward = config.reward;
    this.nextAttackAt = now + Phaser.Math.Between(250, 800);
    this.knockbackUntil = 0;
    this.hitFlashUntil = 0;
    this.hitScale = 1;
    this.enableBody(true, x, y, true, false);
    this.setVisible(false).setVelocity(0, 0);
    this.setScale(config.radius / 22);
    this.setCircle(22, 10, 10);
    this.setMaxVelocity(this.speed);
  }

  pursue(target: Phaser.Physics.Arcade.Sprite, now: number): boolean {
    if (!this.active || !this.body) return false;
    if (now < this.knockbackUntil) {
      this.setVelocity(this.knockbackVelocityX, this.knockbackVelocityY);
      return false;
    }
    if (this.knockbackUntil > 0) {
      this.knockbackUntil = 0;
      this.setMaxVelocity(this.speed);
    }

    const distance = Phaser.Math.Distance.Between(this.x, this.y, target.x, target.y);
    if (this.type === "spitter" && distance < this.attackRange * 0.7) {
      this.setVelocity((this.x - target.x) * 0.8, (this.y - target.y) * 0.8);
    } else if (distance > this.attackRange * 0.78) {
      this.scene.physics.moveToObject(this, target, this.speed);
    } else {
      this.setVelocity(0, 0);
    }

    if (distance <= this.attackRange && now >= this.nextAttackAt) {
      this.nextAttackAt = now + this.attackCooldown;
      return true;
    }
    return false;
  }

  applyKnockbackFrom(sourceX: number, sourceY: number, now: number, speed: number, durationMs: number): void {
    let offsetX = this.x - sourceX;
    let offsetY = this.y - sourceY;
    const distance = Math.hypot(offsetX, offsetY);
    if (distance < 0.001) {
      offsetX = 1;
      offsetY = 0;
    }
    const magnitude = distance || 1;
    this.knockbackVelocityX = (offsetX / magnitude) * speed;
    this.knockbackVelocityY = (offsetY / magnitude) * speed;
    this.knockbackUntil = now + durationMs;
    this.setMaxVelocity(Math.max(this.speed, speed));
  }

  deactivate(): void {
    this.disableBody(true, true);
  }
}
