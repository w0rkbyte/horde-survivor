import Phaser from "phaser";

export class HeartPickup extends Phaser.Physics.Arcade.Sprite {
  healingAmount = 0;
  expiresAt = 0;

  constructor(scene: Phaser.Scene) {
    super(scene, -100, -100, "__WHITE");
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setActive(false).setVisible(false).setDepth(1);
    this.setCircle(12);
    this.setCollideWorldBounds(true);
    this.setDamping(true);
    this.setDrag(0.9);
  }

  spawn(x: number, y: number, healingAmount: number, expiresAt: number): void {
    this.healingAmount = healingAmount;
    this.expiresAt = expiresAt;
    this.enableBody(true, x, y, true, false);
    this.setVisible(false);
    this.setVelocity(0, 0);
  }

  deactivate(): void {
    this.disableBody(true, true);
  }
}
