const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const mainSource = fs.readFileSync(path.join(root, "src", "main.cjs"), "utf8");
const preloadSource = fs.readFileSync(path.join(root, "src", "preload.cjs"), "utf8");
const rendererSource = fs.readFileSync(path.join(root, "src", "renderer", "app.js"), "utf8");

test("local import has no account, entitlement, or network gate", () => {
  const combined = `${mainSource}\n${preloadSource}\n${rendererSource}`;
  assert.doesNotMatch(combined, /accountClient|trialClient|offlineEntitlement|serviceUrl/);
  assert.doesNotMatch(combined, /signIn|signOut|openPurchase|restorePurchase/);
  assert.doesNotMatch(combined, /state\.json|safeStorage|inAppPurchase|openExternal|fetch\(|WebSocket\(/);
  assert.match(mainSource, /ipcMain\.handle\(["']jidu:import-file["']/);
  assert.match(rendererSource, /window\.jidu\.importFile\(file\)/);
  assert.match(rendererSource, /fileInput\.disabled = Boolean\(state\.busy\)/);
});
