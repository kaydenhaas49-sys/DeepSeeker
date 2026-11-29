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
