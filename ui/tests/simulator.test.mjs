import assert from "node:assert/strict";
import test from "node:test";

import { curvePoints, DEFAULT_FORM, localStamp, parseForm, validNode } from "../src/simulator.ts";

test("the form turns into the simulator's input, dropout as a share", () => {
  const parsed = parseForm({ ...DEFAULT_FORM, meanDiff: "8", sd: "25", corr: "0.85", dropout: "15", seed: "20261208" });
  assert.deepEqual(parsed, {
    input: {
      design: "ancova2",
      mean_diff: 8,
      sd: 25,
      corr: 0.85,
      alpha: 0.05,
      power: 0.8,
      dropout: 0.15,
      reps: 2000,
      seed: 20261208,
      n_max: 500,
    },
  });
});

test("the first unusable field is named, and t tests ignore the correlation", () => {
  assert.deepEqual(parseForm({ ...DEFAULT_FORM, meanDiff: "", sd: "10" }), { field: "meanDiff" });
  assert.deepEqual(parseForm({ ...DEFAULT_FORM, meanDiff: "5", sd: "-1" }), { field: "sd" });
  assert.deepEqual(parseForm({ ...DEFAULT_FORM, meanDiff: "5", sd: "10", corr: "1" }), { field: "corr" });
  assert.deepEqual(parseForm({ ...DEFAULT_FORM, meanDiff: "5", sd: "10", dropout: "95" }), { field: "dropout" });
  assert.deepEqual(parseForm({ ...DEFAULT_FORM, meanDiff: "5", sd: "10", seed: "1.5" }), { field: "seed" });
  const t = parseForm({ ...DEFAULT_FORM, design: "ttest2", meanDiff: "5", sd: "10", corr: "" });
  assert.equal(t.input.corr, 0);
});

test("run names follow the research pack's experiment names", () => {
  assert.ok(validNode("baseline"));
  assert.ok(validNode("lit-smd054"));
  for (const bad of ["", "Baseline", "-x", "a b", "../x", "a".repeat(65)]) assert.ok(!validNode(bad), bad);
});

test("the record time is the person's local clock, to the second", () => {
  assert.equal(localStamp(new Date(2026, 11, 8, 9, 5, 7)), "2026-12-08T09:05:07");
});

test("the power curve is scaled into the chart box", () => {
  const points = curvePoints(
    [
      { n: 10, power: 0.2, smoothed: 0.2 },
      { n: 20, power: 0.5, smoothed: 0.5 },
      { n: 30, power: 0.9, smoothed: 0.9 },
    ],
    { width: 200, height: 100 },
  );
  assert.deepEqual(points, [
    { x: 0, y: 80 },
    { x: 100, y: 50 },
    { x: 200, y: 10 },
  ]);
  assert.deepEqual(curvePoints([], { width: 200, height: 100 }), []);
});
