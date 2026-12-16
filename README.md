# Horde Survivor

An asset-free Phaser 3 arena survival game built with TypeScript and Vite. All gameplay graphics and sound effects are generated in the browser; no backend or external assets are required.

## Run locally

```powershell
npm install
npm run dev
```

## Controls

- **WASD / arrow keys** — move
- **Auto-attack** — attacks the nearest enemy; keep moving to survive
- **Shift** — dash (cooldown)
- **Escape** — pause / resume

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
- `src/game/scenes/` — Phaser scene and game flow
- `src/game/entities/` — player, enemy, projectile, and XP orb
- `src/game/systems/` — movement and upgrade rules
- `src/game/managers/` — local save and procedural audio
- `tests/` — unit tests for movement, upgrades, and saved data
