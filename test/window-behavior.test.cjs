const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const mainSource = fs.readFileSync(path.join(root, "src", "main.cjs"), "utf8");
const stylesSource = fs.readFileSync(path.join(root, "src", "renderer", "styles.css"), "utf8");
const htmlSource = fs.readFileSync(path.join(root, "src", "renderer", "index.html"), "utf8");

test("the menu bar window stays available when closed or reactivated", () => {
  assert.doesNotMatch(mainSource, /mainWindow\.on\(["']blur["']/);
  assert.match(mainSource, /mainWindow\.on\(["']close["']/);
  assert.match(mainSource, /event\.preventDefault\(\)/);
  assert.match(mainSource, /mainWindow\.hide\(\)/);
  assert.match(mainSource, /app\.on\(["']activate["']/);
  assert.match(mainSource, /showWindow\(\)/);
});

test("the frameless window has a broad draggable header and button-safe gap", () => {
  assert.match(htmlSource, /class=["']window-drag-region["']/);
  assert.match(
    stylesSource,
    /\.window-drag-region\s*\{(?=[^}]*right:\s*70px;)(?=[^}]*height:\s*108px;)[^}]*-webkit-app-region:\s*drag;/s,
  );
  assert.match(stylesSource, /\.app-header\s*\{[^}]*-webkit-app-region:\s*drag;/s);
  assert.match(stylesSource, /\.icon-button\s*\{[^}]*-webkit-app-region:\s*no-drag;/s);
});

test("the interface exposes only import, eject, language, and quit controls", () => {
  assert.match(htmlSource, /id=["']file-input["']/);
  assert.match(htmlSource, /id=["']eject-button["']/);
  assert.match(htmlSource, /id=["']language-select["']/);
  assert.match(htmlSource, /id=["']quit-button["']/);
  assert.doesNotMatch(htmlSource, /account|auth|login|sign-in|trial|paywall|purchase/i);
});

test("safe eject rejects overlapping requests", () => {
  assert.match(mainSource, /let ejecting = false/);
  assert.match(mainSource, /if \(ejecting\) return \{ ok: true, pending: true \}/);
  assert.match(mainSource, /finally \{\s+ejecting = false/s);
});
