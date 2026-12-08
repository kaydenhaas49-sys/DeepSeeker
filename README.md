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

The classroom/playtest demo follows players through three signal relays and the maintenance wing. Restoring all three relays opens the route to a ruined steel bridge spanning a deep industrial shaft. Cross its damaged deck and truss structure, operate the emergency-release lever, unlock the far maintenance gate, and continue toward the sealed Poolrooms entrance. The Poolrooms remain future content and are not accessible in this build.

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

## Final bridge

The former indoor play-centre and service corridor have been removed. The maintenance-wing setpiece is now a procedural ruined steel bridge over a deep shaft, built from segmented deck plates, heavy longitudinal girders, transverse cross-members, tall side trusses, damaged railings, dangling cables, deep supports, and caged amber work lamps. A manual release lever at the far end opens the maintenance gate. The bridge uses local geometry and materials; it does not download play-centre props or fall back to playground equipment.


## Final cave developer test map

The developer `TESTMAP` command loads `assets/environment_sources/final_cave/cave.fbx` directly through Three.js `FBXLoader`. The FBX is the runtime source of truth; the old Blender-to-GLB export path has been removed from the Pages build.

The FBX is normalized to the same practical scale as the Blender review scene; Three.js imports its coordinates 100 times larger than Blender, so the runtime applies a 1/1000 scale. The test map does not depend on a Blender object name or a separate bridge mesh. It searches imported FBX geometry for an elevated, walkable deck, checks that the player has collision clearance there, and otherwise places the player on another clear horizontal surface sampled from the actual cave meshes. This FBX does not currently expose a collision-clear standalone bridge deck, so the safe fallback is the main walkable cave surface. The same imported cave triangles provide collision for the player and spider. A CI-only Blender workflow reviews the FBX without modifying it; review outputs are kept out of the deployed website.
