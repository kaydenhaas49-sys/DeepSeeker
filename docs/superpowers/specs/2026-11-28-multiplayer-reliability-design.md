# Multiplayer Reliability Design — Section 01

## Intent

Repair the multiplayer issues established in the DeepSeeker engineering audit while keeping one spider simulation authority. Guests in Backrooms must be valid targets, guest sounds must reach the authority, catches and level state must be presented consistently, and remote lights must not remain at stale positions.

## Current constraints

- The implementation baseline is `1c6921087a005d5cde8694fa42555834a679cbd2`.
- The repository contains the browser client only. The configured WebSocket endpoint is `wss://deepseeker-server.deepseeker-server.workers.dev`; no server implementation or server-side protocol tests are available here.
- Existing traffic carries player state and world events in a JSON `state` envelope. The client should preserve that envelope rather than inventing a new server message type.
- The client can validate bounds, level, event shape, sender freshness and rate locally. Only the server can authenticate sender identity, enforce a shared authority lease/epoch, validate rate limits across reconnects, and guarantee reliable event delivery.
- Do not make every client run spider AI. Only an explicit solo session may use local authority while disconnected; a multiplayer session without an open authenticated room must have no AI authority.
- All source changes and commits stay on `codex/deepseeker-complete-repair-20261128`; never push or merge.

## Approaches considered

1. **Keep all policy inside `multiplayer.js` and `main.js`.** Smallest initial diff, but difficult to unit-test without Three.js and the browser globals, and it extends the current monolith.
2. **Extract small pure policy/event helpers; keep rendering, WebSocket transport and encounter presentation in existing modules.** Recommended and selected for this implementation: test selection, level normalization, event validation and sequencing with Node's built-in test runner, while preserving current browser and server message envelopes.
3. **Replace the WebSocket authority protocol and implement the server too.** This would offer the strongest lease and sender validation, but the server source is not present in the repository and cannot be safely changed or verified here. Document the required server contract and implement only client behavior that can be tested.

The user explicitly authorized this staged repair program and directed autonomous execution. The selected client-side approach follows that instruction; server-side guarantees remain marked as external requirements.

## Design

- Use a single validated level set: `backrooms`, `house`, `poolrooms`. Accept `apartment` only as a compatibility alias for `house`; an absent legacy level may default to Backrooms, but an unknown explicit level is invalid and must not make a player eligible.
- Serialize local levels with a strict canonical serializer; normalize incoming legacy absence to Backrooms and explicit unknown values to invalid. Drop invalid/stale remote records from AI candidate snapshots.
- Elect the authority deterministically from the connected roster's join order. In solo mode, local simulation is authoritative. In configured multiplayer, a closed/missing socket, missing room identity or uncertain roster means **no local authority**; this prevents network partitions from creating competing local simulations.
- Build a normalized local-plus-remote player candidate list on the current authority. Exclude wrong-level, caught, stale, invalid and inactive players. Cache line-of-sight checks at a bounded cadence. Select visible candidates by distance with a configurable switch margin; preserve the current target when it remains eligible and a challenger is not meaningfully better. Recent validated sound can seed investigation when no player is visible.
- Keep the spider independent of the player rendering model: pass an adapter containing stable player ID, position, eye height, stance, sprint and flashlight state to the hunter and surface encounter paths.
- Carry guest noise, authority spider snapshots and catch events using sequenced world events already embedded in player-state packets. Validate known event types, numeric ranges, current level, source-player freshness, per-sender rates, duplicate sequence and authority ownership. This is client-side hygiene, not authentication.
- Include active spider presentation and enough serializable controller state for a newly elected connected authority to resume from the latest snapshot where the existing protocol permits it. Never claim safe migration under split-brain without server-issued authority identity/epoch and an atomic handoff.
- For guest catches, the authority identifies the target ID and sends one catch event. The affected client applies its own local input/camera/flashlight/respawn presentation; other clients animate the remote avatar and spider from the same catch event/snapshot. Events are idempotent and target-specific.
- Explicitly disable scene-level remote lights when a low-end client skips position updates; re-enable only after recomputing same-level/range/flashlight state. Dispose light resources when a remote leaves.
- Keep this section focused on multiplayer reliability. Surface graph construction and procedural leg control are later sections.

## Goals

- Host and guest eligibility, stable target persistence and target-specific catch delivery.
- Guest footstep/interact noise reaches the authority with bounded local validation.
- One client authority while a multiplayer room is connected; no local AI authority during multiplayer disconnection.
- Canonical level serialization and correct Poolrooms visibility.
- No stale scene-level remote flashlight.
- Unit-tested pure policy and event rules; clear separation between locally verified client behavior and unverified server/browser behavior.

## Non-goals

- Server code or deployed Cloudflare Worker configuration, which is not included.
- Security claims against modified clients.
- Independent AI simulations on every peer.
- Full surface locomotion or eight-leg pose synchronization in this section.

## Acceptance and verification

- Node built-in tests cover level aliases/invalid input, connected-authority choice, target eligibility/visibility/hysteresis, event validation/rate limits and duplicate/stale event rejection.
- All existing interface checks and top-level JavaScript syntax checks pass.
- Source review confirms every ordinary chase, surface ambush/retreat and catch-position path receives the selected target.
- A real two/three-client run is required before marking guest catch, event relay, reconnect, handover or rendering behavior runtime-verified. If the external server is unavailable, mark those items `FIXED BUT NOT RUNTIME VERIFIED` or `BLOCKED BY EXTERNAL INFRASTRUCTURE`.
