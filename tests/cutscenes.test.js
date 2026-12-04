import test from "node:test";
import assert from "node:assert/strict";
import { CUTSCENES, pickCutscene } from "../src/cutscenes.js";

test("pickCutscene never repeats the previous cutscene", () => {
  const previous = CUTSCENES[0].id;
  for (let i = 0; i < 200; i += 1) {
    const scene = pickCutscene(Math.random, previous);
    assert.notEqual(scene.id, previous);
    assert.ok(CUTSCENES.includes(scene));
  }
});

test("pickCutscene returns a valid entry when there is no previous id", () => {
  const scene = pickCutscene(() => 0, null);
  assert.equal(scene, CUTSCENES[0]);
});
