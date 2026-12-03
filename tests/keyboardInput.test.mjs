import test from "node:test";
import assert from "node:assert/strict";
import {
  isTextEntryTarget,
  shouldCancelPendingCaveLoad,
} from "../keyboardInput.js";

test("recognizes focused form controls as text-entry targets", () => {
  assert.equal(isTextEntryTarget({ tagName: "INPUT" }), true);
  assert.equal(isTextEntryTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isTextEntryTarget({ tagName: "SELECT" }), true);
});

test("recognizes contenteditable targets and descendants", () => {
  assert.equal(isTextEntryTarget({ tagName: "DIV", isContentEditable: true }), true);
  const nested = {
    tagName: "SPAN",
    closest(selector) {
      assert.match(selector, /contenteditable/);
      return { tagName: "DIV", isContentEditable: true };
    },
  };
  assert.equal(isTextEntryTarget(nested), true);
});

test("does not classify the game canvas or ordinary page targets as text entry", () => {
  assert.equal(isTextEntryTarget(null), false);
  assert.equal(isTextEntryTarget({ tagName: "CANVAS", closest: () => null }), false);
  assert.equal(isTextEntryTarget({ tagName: "BODY", closest: () => null }), false);
});

test("Escape cancels only an active cave map that has not finished loading", () => {
  assert.equal(shouldCancelPendingCaveLoad("Escape", true, false), true);
  assert.equal(shouldCancelPendingCaveLoad("Enter", true, false), false);
  assert.equal(shouldCancelPendingCaveLoad("Escape", false, false), false);
  assert.equal(shouldCancelPendingCaveLoad("Escape", true, true), false);
});
