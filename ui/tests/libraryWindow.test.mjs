import assert from "node:assert/strict";
import test from "node:test";

import { LIBRARY_WINDOW_MESSAGE, openLibraryWindow } from "../src/libraryWindow.ts";

test("in the desktop app the library opens as PreLab's own window", () => {
  const sent = [];
  const opened = [];
  openLibraryWindow({ __ORX_DESKTOP__: true, ipc: { postMessage: (msg) => sent.push(msg) }, open: (...a) => opened.push(a) });
  assert.deepEqual(sent, [LIBRARY_WINDOW_MESSAGE]);
  assert.deepEqual(opened, []);
});

test("in a browser the library opens in one named tab", () => {
  const opened = [];
  openLibraryWindow({ open: (...a) => opened.push(a) });
  assert.deepEqual(opened, [["/library", "prelab-library"]]);
});
