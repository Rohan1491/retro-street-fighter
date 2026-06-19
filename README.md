# Retro Street Fighter

A browser-based, retro arcade-style fighting game built with HTML5 Canvas — no
build step, no dependencies. Open `retro-fighter.html` in a browser to play.

## Controls

| Action | Rohan (P1) | Chayanika (P2) |
| --- | --- | --- |
| Move | `A` / `D` | `←` / `→` |
| Jump | `W` | `↑` |
| Block | `S` | `↓` |
| Punch | `F` | `K` |
| Kick | `G` | `L` |
| Special | `H` | `O` |

Best of 3 rounds, 99 seconds per round.

## Project structure

- `retro-fighter.html` / `.css` / `.js` — the game (engine, rendering, UI)
- `assets/sprites/p1/`, `assets/sprites/p2/` — character art (per game-state pose)
- `assets/backgrounds/` — stage art

States without dedicated art fall back to a procedural placeholder silhouette
(see the sprite contract documented at the top of `retro-fighter.js`).
