import Phaser from "phaser";

export class ExperienceOrb extends Phaser.Physics.Arcade.Sprite {
  value = 1;

  constructor(scene: Phaser.Scene) {
    super(scene, -100, -100, "__WHITE");
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setActive(false).setVisible(false).setDepth(0);
    this.setCircle(8);
    this.setCollideWorldBounds(true);
    this.setDamping(true);
    this.setDrag(0.9);
  }

  spawn(x: number, y: number, value: number): void {
    this.value = value;
    this.enableBody(true, x, y, true, false);
    this.setVisible(false);
    this.setVelocity(Phaser.Math.Between(-50, 50), Phaser.Math.Between(-50, 50));
  }

  deactivate(): void {
    this.disableBody(true, true);
  }
}
