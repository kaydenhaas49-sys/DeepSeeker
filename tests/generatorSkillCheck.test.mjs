import test from "node:test";
import assert from "node:assert/strict";
import {
  GENERATOR_SKILL_CHECK_CONFIG,
  angularDistanceDegrees,
  evaluateGeneratorSkillCheck,
  createGeneratorSkillZone
} from "../generatorSkillCheck.js";

test("generatorSkillCheckRecognizesGreatAndGoodContacts",()=>{
  assert.equal(evaluateGeneratorSkillCheck(100,100),"great");
  assert.equal(evaluateGeneratorSkillCheck(114,100),"good");
  assert.equal(evaluateGeneratorSkillCheck(122,100),"good");
});

test("generatorSkillCheckRejectsMissesAndInvalidInputs",()=>{
  assert.equal(evaluateGeneratorSkillCheck(130,100),"miss");
  assert.equal(evaluateGeneratorSkillCheck(NaN,100),"miss");
  assert.equal(evaluateGeneratorSkillCheck(10,Infinity),"miss");
});

test("generatorSkillCheckWrapsCorrectlyAcrossNorth",()=>{
  assert.equal(angularDistanceDegrees(359,1),2);
  assert.equal(angularDistanceDegrees(1,359),2);
  assert.equal(evaluateGeneratorSkillCheck(359,1),"great");
});

test("generatorSkillCheckUsesTheShortestAngularDistance",()=>{
  assert.equal(angularDistanceDegrees(270,90),180);
  assert.equal(angularDistanceDegrees(-5,355),0);
});

test("generatorSkillCheckZoneStaysAwayFromTheDialSeam",()=>{
  assert.equal(createGeneratorSkillZone(()=>0),28);
  assert.ok(createGeneratorSkillZone(()=>0.5)>179);
  assert.ok(createGeneratorSkillZone(()=>1)<332);
  assert.equal(GENERATOR_SKILL_CHECK_CONFIG.requiredHits,3);
});
