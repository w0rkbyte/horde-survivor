import Phaser from "phaser";
import { gameConfig } from "./game/config/gameConfig";
import "./styles/main.css";

const game = new Phaser.Game(gameConfig);

if (import.meta.hot) {
  import.meta.hot.dispose(() => game.destroy(true));
}
