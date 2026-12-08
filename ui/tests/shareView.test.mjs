import assert from "node:assert/strict";
import test from "node:test";
import { formatBytes, previewKind } from "../src/components/shareView.ts";

test("sizes read the way people say them", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(900), "900 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(4 * 1024 * 1024), "4.0 MB");
  assert.equal(formatBytes(undefined), "0 B");
});

test("a shared file is shown in place only when it is text, data or a picture", () => {
  assert.equal(previewKind("40-plan.md"), "markdown");
  assert.equal(previewKind("STATE.MD"), "markdown");
  assert.equal(previewKind("sim/n45/assumptions.csv"), "text");
  assert.equal(previewKind("sim/n45/gpower.json"), "text");
  assert.equal(previewKind("paper/main.tex"), "text");
  assert.equal(previewKind("results/fig.png"), "image");
  assert.equal(previewKind("40-plan.docx"), "download");
  assert.equal(previewKind("40-plan.pdf"), "download");
  assert.equal(previewKind("fig.svg"), "download");
  assert.equal(previewKind("README"), "download");
});
