const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const projectRoot = path.join(__dirname, "..");
const packageJson = require("../package.json");

test("production packaging is signed, hardened, and explicitly local-only", () => {
  assert.equal(packageJson.readhopMode, "local-only");
  assert.equal(packageJson.build.forceCodeSigning, true);
  assert.equal(packageJson.build.mac.hardenedRuntime, true);
  assert.equal(packageJson.build.mac.notarize, true);
  assert.equal(packageJson.build.protocols, undefined);
  assert.equal(packageJson.build.electronFuses.runAsNode, false);
  assert.equal(packageJson.build.electronFuses.enableNodeOptionsEnvironmentVariable, false);
  assert.equal(packageJson.build.electronFuses.enableNodeCliInspectArguments, false);
  assert.equal(packageJson.build.electronFuses.enableEmbeddedAsarIntegrityValidation, true);
  assert.equal(packageJson.build.electronFuses.onlyLoadAppFromAsar, true);
});

test("the packaged source allowlist excludes account and payment modules", () => {
  const files = packageJson.build.files;
  assert.deepEqual(files, [
    "src/main.cjs",
    "src/core.cjs",
    "src/device.cjs",
    "src/mas-kindle-access.cjs",
    "src/copy-helper.cjs",
    "src/preload.cjs",
    "src/renderer/**/*",
    "package.json",
  ]);
  const joined = files.join("\n");
  assert.doesNotMatch(joined, /account|trial|purchase|entitlement|service-config/);
});

test("release verification checks Developer ID, notarization, Gatekeeper, and import", () => {
  const script = fs.readFileSync(path.join(projectRoot, "scripts", "verify-release.sh"), "utf8");
  assert.match(script, /Developer ID Application:/);
  assert.match(script, /stapler validate/);
  assert.match(script, /spctl --assess/);
  assert.match(script, /com\.apple\.quarantine/);
  assert.match(script, /renderer-smoke-test\.cjs/);
  assert.match(script, /e2e-import-test\.cjs/);
});

test("development packaging keeps fuse and ASAR tamper checks", () => {
  const script = fs.readFileSync(path.join(projectRoot, "scripts", "verify-dev-build.sh"), "utf8");
  assert.match(script, /@electron\/fuses/);
  assert.match(script, /ELECTRON_RUN_AS_NODE/);
  assert.match(script, /NODE_OPTIONS/);
  assert.match(script, /Tampered/);
  assert.match(script, /app\.asar/);
});

test("the final write path uses the native helper without an authorization token", () => {
  const core = fs.readFileSync(path.join(projectRoot, "src", "core.cjs"), "utf8");
  const main = fs.readFileSync(path.join(projectRoot, "src", "main.cjs"), "utf8");
  const helper = fs.readFileSync(path.join(projectRoot, "native", "readhop-copy.swift"), "utf8");
  assert.match(core, /typeof copyBook !== ["']function["']/);
  assert.doesNotMatch(core, /authorizeImport|pendingPermits|trialSummary/);
  assert.match(main, /copyWithHelper\(copyHelperPath, request\)/);
  assert.doesNotMatch(helper, /authorization|permit|offlineLease|publicKey/i);
  assert.match(helper, /sha256File/);
});

test("Mac App Store packaging remains sandboxed but has no product dependency", () => {
  const config = require("../electron-builder.mas.cjs");
  const entitlements = fs.readFileSync(path.join(projectRoot, "build", "entitlements.mas.plist"), "utf8");
  const preflight = fs.readFileSync(path.join(projectRoot, "scripts", "mas-preflight.sh"), "utf8");
  assert.match(entitlements, /com\.apple\.security\.app-sandbox/);
  assert.doesNotMatch(entitlements, /com\.apple\.security\.network/);
  assert.match(entitlements, /com\.apple\.security\.files\.user-selected\.read-write/);
  assert.deepEqual(config.mas.binaries, [
    "Contents/Resources/readhop-copy",
    "Contents/Resources/readhop-eject",
  ]);
  assert.doesNotMatch(preflight, /macAppStoreProductId|offlineEntitlement|service-config/);
});
