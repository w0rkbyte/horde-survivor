import Phaser from "phaser";
import { gameBalance } from "../config/balance";

export class Projectile extends Phaser.Physics.Arcade.Sprite {
  damage = 0;
  expiresAt = 0;
  critical = false;

  constructor(scene: Phaser.Scene, texture: string) {
    super(scene, -100, -100, texture);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setActive(false).setVisible(false).setDepth(3);
    this.setCircle(gameBalance.player.projectileRadius);
  }

  fire(
    x: number,
    y: number,
    angle: number,
    damage: number,
    now: number,
    critical: boolean,
    speed: number = gameBalance.player.projectileSpeed,
    lifetime: number = gameBalance.player.projectileLifetime,
  ): void {
    this.damage = damage;
    this.critical = critical;
    this.expiresAt = now + lifetime;
    this.enableBody(true, x, y, true, true);
    this.setRotation(angle).setTint(critical ? 0xffdf6e : 0x9effe1);
    this.setVelocity(
      Math.cos(angle) * speed,
      Math.sin(angle) * speed,
    );
  }

  deactivate(): void {
    this.disableBody(true, true);
  }
}
