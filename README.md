# Horde Survivor

A 3D Phaser 3 arena survival game built with TypeScript, Three.js, and Vite. Three.js renders the perspective arena, animated KayKit player and skeleton models, forest props, projectiles, and XP; Phaser Arcade Physics and its UI continue to drive gameplay. No backend or external runtime APIs are required.

## Run locally

```powershell
npm install
npm run dev
```

## Controls

- **WASD / arrow keys** — move relative to the camera; the survivor turns with movement
- **Mouse aim + hold left click** — attack repeatedly
- **Shift** — dash (cooldown)
- **Mouse drag** — orbit the camera
- **Hold both mouse buttons** — move forward
- **Escape** — pause / resume

Collect the glowing hearts in the arena to restore health.

The HUD also provides pause, sound, and fullscreen controls.

## Verify and build

```powershell
npm test
npm run build
npm run preview
```

The production output is written to `dist/`. Vite uses relative asset paths so the same output can be hosted at a domain root or a subpath.

## Static deployment

### GitHub Pages

Push to `main` to build and deploy automatically. The live game is at
<https://w0rkbyte.github.io/horde-survivor/>.

### Cloudflare Pages

- Build command: `npm run build`
- Output directory: `dist`
- No server-side runtime, environment variables, or API keys are needed.

### itch.io

1. Run `npm run build`.
2. Zip the **contents** of `dist/` so `index.html` is at the ZIP root.
3. Upload the ZIP as an HTML game and enable **This file will be played in the browser**.

## Structure

- `src/game/config/` — arena and balance configuration
- `src/game/scenes/` — Phaser scene, game flow, and HUD
- `src/game/entities/` — player, enemy, projectile, XP orb, and synchronized 3D world view
- `src/game/systems/` — movement and upgrade rules
- `src/game/managers/` — local save and procedural audio
- `tests/` — unit tests for movement, upgrades, and saved data
- `public/assets/runtime/` — curated KayKit character, skeleton, forest models, animations, weapons, and CC0 licenses

## Asset credits

Player models, weapons, and animation clips are by **Kay Lousberg** from the [KayKit Adventurers Character Pack](https://kaylousberg.com/game-assets/characters-adventurers). Enemy models and animation clips are from the KayKit Skeletons Character Pack; forest props are from the KayKit Forest Nature Pack. All are by Kay Lousberg and licensed CC0 1.0; their license files are retained alongside the runtime assets. The full uploaded source packs stay local and are excluded from Git and production builds; only the selected runtime subset ships with the game.
