# Backrooms: Lost Signal

A browser-based Three.js liminal-horror game.

## Play

Self-hosted game: https://lostsignal.lnxhosting.ca

## Active implementation

The active game is the browser version, starting at `index.html` and `main.js`. Core systems are split across modules including:

- `world.js` — environment and world logic
- `player.js` — first-person movement and controls
- `character.js` — player character and flashlight model
- `spiderHunter.js` and `signalStalker.js` — enemy behavior
- `multiplayer.js` — real-time multiplayer client
- `audio.js` and `textures.js` — audio and visual systems

The old Godot prototype and unrelated reference-project files are not part of the active game.

## Campaign progression

The classroom/playtest demo follows players through three signal relays and the maintenance wing. Restoring all three relays opens the route into the final service hallway. Follow the corridor to its emergency-release panel, unlock the far maintenance door, and continue toward the sealed Poolrooms entrance. The Poolrooms remain future content and are not accessible in this build.

Decorative assets load automatically from 3DAssets.dev's CC0 CDN. They are
optional during boot, so a failed prop request cannot block the main menu or
normal Backrooms gameplay.

Models integrated:
- [Poolroom hall](https://3dassets.dev/assets/liminal-spaces-kit-poolroom-hall-d800e372) — Poolrooms architecture
- [Transmitter cabinet](https://3dassets.dev/assets/broadcast-tower-and-relay-station-broadcast-tower-and--fa1fb98a) — signal relays
- [Fire door module](https://3dassets.dev/assets/hotel-and-resort-operations-corridor-fire-door-module-95fdcb74) — Poolrooms entrance

The assets are CC0 1.0 Universal and load directly as GLB files, so no manual
download or copying into the assets folder is needed.

## Controls

- **W A S D** — move
- **Shift** — sprint
- **Ctrl** — crouch
- **F** — flashlight
- **R** — tune the field receiver (when equipped)
- **N** — multiplayer map
- **Tab** — controls

## Field receiver

Restoring the first signal relay unlocks the handheld receiver. `Q` swaps it with the flashlight, and `R` cycles three bands: the active mission carrier, intermittent unlisted transmissions, and a quiet comparison band. The receiver shows carrier strength without giving exact bearings or coordinates.
## Run locally

Because the game uses ES modules and fetches assets, serve the repository over HTTP instead of opening `index.html` directly. One simple option is:

```bash
python -m http.server 8000
```

Then open http://localhost:8000. This starts the static web server only; multiplayer remains dependent on its configured backend.

## Assets and licensing

Keep the individual `THIRD_PARTY_LICENSE_*.txt` files with the assets they cover. The spider model is loaded from `assets/Spider-Psionic.zip`.

## Final hallway

The former indoor play-centre has been removed. The maintenance-wing setpiece is now a fully procedural industrial service corridor with sealed side doors, exposed ceiling pipework, worn floor tiles, flickering fluorescent fixtures, and a manual emergency-release panel at the far exit. The room uses local geometry and materials; it no longer downloads play-centre props or falls back to playground equipment.
