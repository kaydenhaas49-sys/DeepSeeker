import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, "..");

// The model builder only needs a 2D canvas for its enamel dial texture.
// A small context stub lets the actual Three.js geometry run in Node.
const context = new Proxy({}, {
  get(_target, property) {
    if (property === "createRadialGradient") {
      return () => ({ addColorStop() {} });
    }
    return () => {};
  },
  set() {
    return true;
  }
});
globalThis.document = {
  createElement(name) {
    assert.equal(name, "canvas");
    return {
      width: 0,
      height: 0,
      getContext(type) {
        assert.equal(type, "2d");
        return context;
      }
    };
  }
};

const { createPocketCompassModel } = await import("../storyMission.js");
const model = createPocketCompassModel();
const names = new Set();
model.root.traverse((object) => names.add(object.name));

for (const required of [
  "CompassLowerHousing",
  "CompassKnurl_0",
  "CompassEnamelDial",
  "PocketCompassBrassBezel",
  "CompassRaisedGlassDome",
  "CompassNorthNeedle",
  "CompassSouthNeedle",
  "CompassNeedlePivot",
  "CompassCarryHinge",
  "CompassCarryRing"
]) {
  assert.ok(names.has(required), "missing physical compass part: " + required);
}

const dome = model.root.getObjectByName("CompassRaisedGlassDome");
assert.equal(dome.material.isMeshPhysicalMaterial, true);
assert.equal(dome.geometry.type, "SphereGeometry");
assert.equal(model.root.getObjectByName("CompassNorthNeedle").geometry.type, "ExtrudeGeometry");
assert.equal(model.root.getObjectByName("CompassCarryRing").geometry.type, "TorusGeometry");
assert.equal(model.needleGroup.parent, model.root);
assert.equal(model.roseGroup.parent, model.root);
assert.equal(model.root.userData.isPhysicalCompass, true);
assert.ok(Math.abs(model.root.scale.x - 0.36) < 1e-9, "model must stay pocket-sized");

const storySource = readFileSync(resolve(rootDir, "storyMission.js"), "utf8");
const mainSource = readFileSync(resolve(rootDir, "main.js"), "utf8");
assert.match(storySource, /const compass = createPocketCompassModel\(\)/);
assert.match(mainSource, /import \{ StoryMissionWorld, createPocketCompassModel \}/);
assert.match(mainSource, /const carriedCompassModel = createPocketCompassModel\(\)/);
assert.match(mainSource, /compassNeedleGroup\.rotation\.y/);
assert.doesNotMatch(mainSource, /compassViewBody|compassViewFace|compassNeedleGroup\.rotation\.z/);

console.log("PASS physical pocket compass model: geometry, scale, glass, needle and shared pickup/viewmodel");
