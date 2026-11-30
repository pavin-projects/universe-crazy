import test from "node:test";
import assert from "node:assert/strict";
import {
  battlePayout,
  explorePayout,
  insertRanked,
  fastestClearBetter,
  tallyToRanking,
  addWinToTally,
  upgradeMultipliers,
  voxelizePixels
} from "../src/progression.js";

test("explore clears pay more than losses and reward kills", () => {
  assert.ok(explorePayout({ won: true, kills: 0 }) > explorePayout({ won: false, kills: 0 }));
  assert.equal(explorePayout({ won: false, kills: 3 }), 40);
  assert.equal(battlePayout(true) > battlePayout(false), true);
});

test("fastest clears rank ascending and the list is capped", () => {
  let board = [];
  for (let i = 0; i < 250; i += 1) {
    board = insertRanked(board, { seconds: 300 - i }, fastestClearBetter, 200);
  }
  assert.equal(board.length, 200);
  assert.equal(board[0].seconds, 51);
});

test("win tallies rank most wins first", () => {
  let tally = addWinToTally({}, "Ada");
  tally = addWinToTally(tally, "Ada");
  tally = addWinToTally(tally, "Bo");
  assert.deepEqual(tallyToRanking(tally)[0], { name: "Ada", wins: 2 });
});

test("upgrade multipliers are clamped to the max level", () => {
  assert.equal(upgradeMultipliers(99).power, upgradeMultipliers(5).power);
});

test("voxelizing a pixel grid keeps colours and drops transparent cells", () => {
  const width = 2;
  const height = 2;
  const rgba = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 255]);
  const voxels = voxelizePixels(rgba, width, height, 2);
  assert.deepEqual(voxels, ["#ff0000", null, null, "#00ff00"]);
});
