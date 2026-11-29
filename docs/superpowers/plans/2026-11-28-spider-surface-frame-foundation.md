# Spider Surface-Frame Foundation

Branch: `research/spider-locomotion-20261128`  
Base: `final-attempt-one` at `170aaf32c8df2a8145d8f3db1b31e7185edc042a`

## Implemented in this slice

- Added pure surface-frame math that projects headings onto a tangent plane and transports a prior tangent direction using the shortest rotation between surface normals.
- Replaced the surface controller's fixed world-axis orientation fallback with the transported frame.
- Included the current surface normal and forward tangent in spider snapshots. Older snapshots without this optional field remain valid.
- Expanded the repair workflow filters so pushes to `final-attempt-one` and this research branch trigger the existing Node tests and syntax/interface checks.

## Important limits

This stabilizes the existing scripted floor-to-wall-to-ceiling sequence. It does **not** create a general surface graph, discover arbitrary corners, or make the spider walk over arbitrary geometry. The current controller still follows its authored approach, wall, corner, and ceiling phases.

The normal Backrooms spider is the imported Spider-Psionic FBX and is still driven by `AnimationMixer`. This slice does not insert leg IK into that rig. The procedural `SignalStalkerRig` is not the normal gameplay visual rig, so changing it alone would not solve the visible spider's foot sliding.

## Next implementation gates

1. Inspect the actual FBX skeleton/rest pose and map all eight leg chains and foot locators by hierarchy and transforms. Do not guess bone names.
2. Add a dedicated spider lab scene with floor, ramp, wall, inside/outside corners, ceiling, narrow passage, surface-normal/contact visualizers, and deterministic pose controls.
3. Prototype one leg on the actual imported rig. Compare Three.js CCD IK with constrained FABRIK; apply the IK pose after the animation mixer update and preserve the authored animation as the base pose.
4. Add per-foot stance/swing state, adaptive duty factor, reachable landing candidates, collision-free swing paths, and support checks. Feet should remain planted in world space during stance.
5. Expand to all eight legs, then profile at varied frame rates and distances. Synchronize high-level surface/gait state; derive leg poses locally instead of transmitting every bone each frame.
6. Treat full surface traversal and authoritative multiplayer handoff as separate verification gates. Server-issued authority epochs still require the external relay server implementation.

## Verification status

The pure frame-math tests cover orthonormality, floor/wall/ceiling transport, antiparallel normals, degenerate headings, and invalid normals. Browser locomotion, imported-FBX IK, multiplayer reconnect, and server authority remain unverified by this client-side foundation.


## One-leg IK prototype milestone

The checked-in archive was parsed with the matching Three.js r165 FBXLoader in GitHub Actions. It contains two copies of spider.fbx; each has one skinned mesh, one 51-bone skeleton, eight five-bone leg chains, one 11-second animation take, and eight foot locator empties named L1–L4 and R1–R4.

The opt-in prototype targets the authored front-left chain L_Leg1 → L_Leg11 → L_Leg12 → L_Leg13 → L_Leg14 and its L1 locator. A custom CCD pass accepts the locator's world position, avoiding a synthetic target bone in the skinned skeleton. It runs after the animation mixer, is authority-only in multiplayer, skips surface transitions and catch presentation, and is enabled with ?spider-ik-prototype=1. The stride uses the gameplay yaw convention (+Z forward). All other legs and the default game path remain unchanged.

The solver has synthetic-chain unit tests for chain validation, convergence, root pinning, unreachable-target clamping, and invalid input. These verify the IK math and integration contract, not the imported model's visual quality in a browser. The opt-in single-leg prototype still needs visual testing at normal play speeds and around corners before expanding to more legs.


The selected eight-iteration runtime setting reduced the rest-pose L1 locator error from 0.396 to 0.223 game units in the scaled FBX probe (no reach clamp, finite bone rotations). This remains a single-leg, opt-in prototype; animation-phase and browser play tests are still required.
