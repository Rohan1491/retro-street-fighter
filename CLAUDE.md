# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repo scope

This directory contains **multiple unrelated projects** that happen to share one folder. The retro fighting game is the one tracked in git (origin: `github.com/Rohan1491/retro-street-fighter`, deployed via GitHub Pages). The other files present on disk are explicitly excluded via `.gitignore` and should not be touched unless the user is specifically working on them:

- `index.html`, `script.js`, `style.css` — an unrelated Tic-Tac-Toe game
- `fight.html`, `fight.js`, `fight.css` — an earlier, unrelated "Husband vs Wife Fighter" prototype
- `Street fighter/` — raw, unprocessed source photos (the game only needs the cropped/background-removed PNGs already committed under `assets/sprites/`)
- `assets/characters/` — leftover photos from the old `fight.html` prototype

When asked to work on "the game," that means `retro-fighter.html` / `.css` / `.js`.

## Running the game

No build step, no dependencies, no package.json. Open `retro-fighter.html` directly in a browser (or serve the folder statically). There is no test suite, linter, or build command — verification is done by loading the page and play-testing in a real or headless browser (e.g. via Playwright) and checking for console errors.

The live deployed copy is at `https://rohan1491.github.io/retro-street-fighter/retro-fighter.html`, served by GitHub Pages from the `master` branch root. Pushing to `master` redeploys it automatically within a minute or two.

## Architecture (`retro-fighter.js`)

Single vanilla-JS file, no modules/bundler. Everything is top-level state and functions operating on two `fighter` objects via a `requestAnimationFrame` loop. Key pieces, in the order they appear in the file:

- **Sprite contract** (comment block at the very top) — documents the *unused* sprite-sheet path (frame-strip animations via `basePath`/`frameWidth`/`animations`). The game currently uses the simpler single-pose-image path instead (see `CHARACTERS.images` below); don't confuse the two when adding new art.
- **Tunable constants** — movement speed, stage bounds, and per-move timing/range/damage (`PUNCH_*`, `KICK_*`, `SPECIAL_*`, `BURST_*`). Several have explicit margin comments that encode a previously-hit bug class and must not be violated:
  - `PUNCH_RANGE` / `KICK_RANGE` must stay **greater than** `MIN_GAP` — otherwise the minimum allowed distance between fighters is larger than attack range and moves can never land (this exact bug happened once).
  - `*_HIT_AT` must stay **less than** the move's total duration (`PUNCH_TOTAL`, `KICK_TOTAL`, `SPECIAL_CAST`) — the hit-resolution timeout is scheduled at `HIT_AT`, and if it fires after the state has already reverted to idle, `resolveHit`'s `attacker.state !== requiredState` guard silently swallows the hit.
- **`CHARACTERS`** — per-fighter config: name, colors, icon, `facingBase` (which way the source art faces by default — P1's faces right (`1`), P2's faces left (`-1`); the renderer multiplies this by runtime `facing` to flip correctly), `specialType` (`'projectile'` default vs `'burst'` for P2's short-range fire breath), `keys` (keyboard bindings), and `images` (maps a game state to either one pose image or an array of images cycled as a walk cycle). **Any state not listed in `images` falls back to a procedural placeholder silhouette** (`drawFighterPlaceholder`) — this is intentional and lets new characters/poses be added incrementally without breaking anything missing art.
- **`makeFighter` / fighters state** — builds the two runtime fighter objects from `CHARACTERS`; `fighters.p1` / `fighters.p2` are the live mutable game state (hp, x, state, stateTime/stateDuration, animClock, cooldown timestamps).
- **State machine** — each fighter has a `state` (`idle`, `walk`, `jump`, `block`, `punch`, `kick`, `special`, `hit`, `ko`, `win`) plus `stateTime`/`stateDuration`; `setState()` resets the clock. The main loop advances `stateTime` and reverts to `idle` once `stateDuration` elapses for transient states.
- **Move functions** (`punch`, `kick`, `special`, `startJump`, `startBlock`/`endBlock`) — each guards on current state + per-move cooldown timestamp (`nextPunch`/`nextKick`/`nextSpecial`), sets state/duration, and (for attacks) schedules `resolveHit` via `trackTimeout` at the move's `HIT_AT` offset.
- **`resolveHit(attackerKey, requiredState, range, dmgRange, verb)`** — the shared hit-resolution path for punch/kick/burst-special: re-checks the attacker is still in the expected state (race-condition guard, see above), checks range and that the defender isn't airborne, applies block damage reduction, and calls `applyDamage`.
- **Projectiles** — only used by the generic `'projectile'` specialType (not currently assigned to either character); `updateProjectiles` moves and collides them each frame. P2's burst special intentionally bypasses this and resolves instantly via `resolveHit` instead — see the comment above `BURST_RANGE`.
- **Rendering** (`drawFighter` → `drawFighterSprite` or `drawFighterPlaceholder`) — `drawFighterSprite` applies `facing * facingBase` flipping and, for states reusing a single static pose image (P2 currently has no dedicated walk/jump/block art), fakes motion procedurally: a bob+tilt cycle for walk, a vertical stretch for jump, a vertical squash for block. When adding real pose art for a state that currently relies on this trick, the procedural effect for that state should be removed since it was only a stand-in for missing art.
- **Canvas resolution**: the canvas backing store (set in HTML, `1152x672`) is `RENDER_SCALE = 3` times the logical game space (`CANVAS_W/CANVAS_H = 384x224`). All gameplay constants and draw calls stay in the 384x224 logical space; `ctx.scale(RENDER_SCALE, RENDER_SCALE)` is the only thing that maps them to the sharper backing store. `imageSmoothingEnabled` must stay `true` (photographic sprites downscaled with smoothing off turn to noise) — the actual retro/blocky look comes from `image-rendering: pixelated` on the `<canvas>` element in CSS (upscaling the backing store to display size), not from disabling smoothing during draws.
- **Background**: `drawBackground` draws `assets/backgrounds/stage1.jpg` cover-fit, cropping `STAGE_BG_CROP_TOP` px off the top to hide baked-in text in the source art, falling back to a procedural synthwave gradient/grid if the image hasn't loaded.
- **Round/match flow**: `startRound` → countdown timer + `applyDamage`/`endRound` on KO or time-up → `endMatch` after `ROUNDS_TO_WIN` round wins → `resetMatch` (bound to both reset buttons) clears all timers and restarts from round 1.

## Adding new character art

Drop the processed (transparent/cropped) image under `assets/sprites/p1/` or `assets/sprites/p2/` and reference it from that character's `images` map in `CHARACTERS`. No code changes needed beyond that — unmapped states keep using the placeholder or a reused pose. Source/raw photos belong in the git-ignored `Street fighter/` folder, not in `assets/`.
