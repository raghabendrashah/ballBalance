# Ball Balance

A simple 3D browser game built with [Three.js](https://threejs.org/). Roll the ball along a floating track to the golden goal ring without falling off.

## How to play

| Key | Action |
| --- | --- |
| W / ↑ | Roll forward |
| S / ↓ | Roll backward |
| A / ← | Roll left |
| D / → | Roll right |
| R | Restart |

**Touch / mouse:** press anywhere on the screen and drag to roll. A joystick appears under your finger. The further you drag, the harder the ball rolls. The ↻ button in the top-right corner restarts.

- Green platforms are checkpoints. If you fall, you respawn at the last one you touched.
- The orange platform slides side to side, so time your crossing.
- The track gets narrower as you go.

## Running it

The game uses ES modules, so browsers won't run it if you open `index.html` directly from disk. Serve the folder instead:

- **VS Code:** right-click `index.html` and choose **Open with Live Server**
- **Node:** `npx serve .`
- **Python:** `python -m http.server`

Three.js loads from a CDN, so you need an internet connection.

## Files

- `index.html`: page markup, HUD and overlay
- `style.css`: HUD and menu styling
- `main.js`: scene, track, ball physics, camera and game loop

The track layout is the `TRACK` array at the top of `main.js`. Add or edit segments there to build new levels.
