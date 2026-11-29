# Multiplayer Reliability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Make the browser client select any eligible Backrooms player for one authoritative spider, synchronize target-specific noise/catch events, and normalize authority, level and flashlight state.

**Architecture:** Extract pure level, authority, target-selection and event-validation policy into small ES modules that can be tested without Three.js. Keep WebSocket transport in `multiplayer.js` and game presentation in `main.js`; retain the current relayed `state` envelope because the server source is external.

**Tech Stack:** Existing browser ES modules, Three.js 0.165.0, Node.js 22 built-in `node:test`; no new runtime package.

**Spec:** `docs/superpowers/specs/2026-11-28-multiplayer-reliability-design.md`

## Global Constraints

- Baseline commit: `1c6921087a005d5cde8694fa42555834a679cbd2`.
- Keep every implementation commit local on `codex/deepseeker-complete-repair-20261128`; do not push or merge.
- The multiplayer server implementation is not in this repository; do not claim server-authenticated authority, shared rate enforcement or end-to-end delivery without it.
- Do not run spider AI independently on every multiplayer client.
- Keep the current game design and state envelope compatible.
- Tests must be written and observed failing before production code is added.

## Review Focus

- Multiplayer configured but socket closed: authority must be false, and solo fallback must not create split-brain.
- A connected guest is closer/visible while the host is caught or on another level: target must be the guest.
- Current visible target and slightly closer challenger: target identity must remain stable until the configured margin is crossed.
- Duplicate, stale, malformed, wrong-level or over-rate noise/catch payload: reject without mutating AI state.
- Low-end remote player exits update radius with flashlight on: scene light must be disabled and later re-enabled at the new position.
- Authority handoff during chase/catch: client state may resume only from a valid latest snapshot; external server lease/epoch remains unverified.

---

### Task 1: Pure level, authority and spider target policy

**Files:**
- Create: `multiplayerPolicy.js`
- Create: `tests/multiplayerPolicy.test.mjs`
- Create: `tests/spiderTargeting.test.mjs`

**Interfaces:**
- Produces `normalizeGameLevel(value) -> "backrooms" | "house" | "poolrooms" | null`.
- Produces `selectConnectedAuthority(joinOrder, connectedIds) -> string | null`.
- Produces `isLocalWorldAuthority({solo, multiplayerConfigured, socketOpen, localId, authorityId}) -> boolean`.
- Produces `selectSpiderTarget(candidates, currentId, options) -> candidate | null`. Candidate fields: `id`, canonical `level`, `x`, `z`, `distance`, `visible`, `caught`, `active`, `heardAt`, and `fresh`. Options include `level`, `now`, `soundMemorySeconds`, `switchMargin` and `currentTargetHoldSeconds`.

- [x] Write these tests: `normalizesOnlySupportedLevelsAndApartmentAlias`, `selectsFirstConnectedIdInJoinOrder`, `soloMaySimulateButDisconnectedRoomMayNot`, `rejectsIneligibleSpiderTargets`, `rejectsNonNumericDistance`, `rejectsBlankTargetIds`, `prefersVisibleEligibleTarget`, `usesRecentNoiseWhenNoTargetIsVisible`, `keepsCurrentTargetUntilSwitchMarginIsExceeded`, `retainsRecentlySeenCurrentTargetWhenNoFreshPerceptionExists`, and `breaksEqualTargetScoresById`.
- [x] Run `node --experimental-default-type=module tests/multiplayerPolicy.test.mjs` and `node --experimental-default-type=module tests/spiderTargeting.test.mjs`; expected missing-export assertions failed.
- [x] Implement only the pure policy needed by those tests. Invalid coordinates/IDs/explicit levels are ineligible; the `apartment` alias maps to `house`; only an absent legacy level may default to Backrooms at the normalization boundary.
- [x] Re-run the two tests; all assertions pass.
- [x] Run `node --experimental-default-type=module tests/multiplayerPolicy.test.mjs` and `node --experimental-default-type=module tests/spiderTargeting.test.mjs`; 3 and 8 subtests pass respectively.
- [x] Commit `feat: add tested multiplayer target policies`.

### Task 2: Multiplayer level, authority and remote-state lifecycle

**Files:**
- Modify: `multiplayer.js`, `multiplayerPolicy.js`
- Test: `tests/multiplayerPolicy.test.mjs`

**Interfaces:** consume Task 1 policy functions.

- [x] Add `serializesCanonicalPoolroomsLevel`, `defaultsOnlyMissingLegacyLevelToBackrooms`, `keepsUnknownRemoteLevelInvalid`, and `filtersStaleOrInvalidPlayerSnapshots` before integration.
- [x] Run the new tests and observe the expected missing-export assertions.
- [x] Implement `serializeGameLevel(value)`, `normalizeRemoteGameLevel(value)` and `getFreshPlayerSnapshots(records, nowMs, maxAgeMs = 3500)` in `multiplayerPolicy.js`; tests cover strict outbound values, legacy absence, explicit unknown values, freshness, level validity and caught/invalid-position records.
- [x] Integrate canonical level normalization in both `sendState` and `normalizeState`.
- [x] Use Task 1 authority policy in `getWorldAuthorityId()` and `isWorldAuthority()`; multiplayer configured with a closed socket or no room ID does not locally simulate. Authority fallback ordering is locale-independent.
- [x] Track remote state receipt time, preserve position validity, and expose immutable player snapshots for `main.js`; filter stale snapshots and clear remote entries on disconnect.
- [x] Run all policy tests and top-level JS syntax checks; interface check and `git diff --check` pass.
- [x] Commit `fix: keep multiplayer authority and levels consistent` (`9d8d198`).

### Task 3: Guest noise and all-player spider targeting

**Files:**
- Create: `multiplayerEvents.js`
- Modify: `multiplayer.js`, `main.js`
- Test: `tests/spiderTargeting.test.mjs`, `tests/multiplayerEvents.test.mjs`

**Interfaces:** consume Task 1 target selector and Task 2 normalized roster/level policy.

- [x] Write `rejectsMalformedOrWrongLevelNoise`, `clampsNoiseFieldsToAllowedRanges`, `rejectsDuplicateOrOlderSenderSequence`, `rateLimitsNoisePerSender`, and `selectsGuestWhenHostIsIneligible` before implementation.
- [x] Run tests and observe the expected missing-module/export failures.
- [x] Implement pure `normalizePlayerNoiseEvent(payload, expectedLevel)`, `clampNoisePosition(...)` and `RemoteEventGate.accept(senderId, sequence, nowMs)` in `multiplayerEvents.js`; the helpers do not mutate game state. Only noise events use the rate gate, so it cannot suppress unrelated mission events.
- [x] Broadcast local footsteps, successful interaction noise and level/time/position metadata only when connected. The host continues to feed its own noise directly to the local hunter.
- [x] On the authority, accept only fresh guest noise from an eligible remote state, clamp position to a 6 m radius around that player's latest position, validate same level, and feed `hearNoise` with sender stance/running/intensity.
- [x] Build local-plus-remote target candidates and cache visibility checks at a bounded cadence. Use the selected target adapter for hunter update, surface controller target position, chase/ambush/pounce, retreat and catch detection. Preserve investigation at last-known/noise positions when no live candidate is visible.
- [x] Re-run focused and full unit tests, then syntax/interface checks.
- [ ] Commit `feat: target and hear every eligible multiplayer player`.

### Task 4: Target-specific catch events and resumable client snapshot

**Files:**
- Modify: `multiplayer.js`, `main.js`, `spiderHunter.js`, `spiderSurface.js` only as needed for serializable state.
- Create/modify tests: `tests/multiplayerEvents.test.mjs`, `tests/spiderSnapshot.test.mjs`.

**Interfaces:** consume the normalized event gate and selected target from Tasks 1–3.

- [ ] Add `acceptsCatchOnlyForCurrentAuthorityAndEligibleTarget`, `rejectsDuplicateCatchEvent`, `normalizesVersionedSpiderSnapshot`, and `restoresHunterModeAndPathFromSnapshot` before implementation.
- [ ] Run tests to observe the expected missing behavior.
- [ ] When the authority catches its local player, keep the existing authored first-person sequence. When it catches a remote player, publish one sequenced `spider_catch` world event containing encounter ID, target ID and captured start pose; do not freeze the host.
- [ ] Apply guest-local input/camera/flashlight catch presentation only when the received authority event addresses the local ID. Render remote caught animation/presentation from the same event/snapshot and ensure reset is idempotent.
- [ ] Add `SpiderHunter.exportState()/restoreState(state)` and `SpiderSurfaceController.exportState()/restoreState(state)` for finite, bounded controller values; store the latest accepted snapshot on peers and restore it only after a connected deterministic authority change. Clamp and schema-version the payload.
- [ ] Keep disconnected multiplayer peers non-authoritative. Document that server-authenticated authority epochs and durable handoff cannot be guaranteed without server code.
- [ ] Run tests, syntax/interface checks and review snapshot payload size/fields.
- [ ] Commit `feat: synchronize spider catches and encounter state`.

### Task 5: Remote flashlight culling and disposal

**Files:**
- Modify: `multiplayer.js`, `character.js` if disposal behavior needs correction.
- Test: `tests/remoteFlashlightPolicy.test.mjs`.

**Interfaces:** consume normalized level and remote freshness from Task 2.

- [ ] Write `disablesRemoteLightWhenLowEndUpdateIsSkipped`, `requiresSameLevelNearbyAndEnabledToShowBeam`, `refreshesBeforeReenablingAfterReentry`, and `disposesRemoteLightOnLeave`.
- [ ] Run tests and observe failure for stale light state.
- [ ] Explicitly disable scene-level light and lens glow whenever remote-light transforms are skipped or the remote is out of range/different level; refresh position before enabling again.
- [ ] Ensure light, target, geometry and material are disposed exactly once on leave/reconnect.
- [ ] Run focused/full tests and syntax/interface checks.
- [ ] Commit `fix: clear culled remote flashlight lights`.

### Task 6: Branch CI and Section 01 verification ledger

**Files:**
- Modify: `.github/workflows/branch2-check.yml` or add a dedicated workflow for the requested/codex branches.
- Modify: `scripts/check-interface-rework.mjs` only if it is the existing suitable place for a static check; do not add gameplay behavior assertions to a text grep script.
- External: `/tmp/deepseeker-development-report.md`.

- [ ] Add workflow filters covering the requested baseline and implementation branch; run the same local commands in the job.
- [ ] Run all Node tests, the interface script, top-level JS syntax checks, `git diff --check`, and inspect the complete Section 01 diff.
- [ ] Mark browser/server-dependent checks as unverified/blocked unless a live two-client run is actually available.
- [ ] Update the external development report with modified files, addressed findings, test output, server limitations and local commit SHAs.
- [ ] Commit `ci: validate multiplayer policy tests on repair branch`.

## Whole-section completion check

Run each `tests/*.test.mjs` file with `node --experimental-default-type=module`, `node ./scripts/check-interface-rework.mjs`, a syntax check for every top-level JS module, and `git diff --check`. Inspect the final diff and status. Do not mark guest catch, reconnect, migration or remote rendering runtime verified without real clients and the external relay server.
