const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { after, before, test } = require("node:test");
const { CopyHelperError, copyWithHelper } = require("../src/copy-helper.cjs");

const execFileAsync = promisify(execFile);
const projectRoot = path.join(__dirname, "..");
const helperPath = path.join(os.tmpdir(), `readhop-copy-local-test-${process.pid}`);
const productionHelper = `${helperPath}-release`;

before(async () => {
  const target =
    process.arch === "x64"
      ? "x86_64-apple-macos12.0"
      : "arm64-apple-macos12.0";
  const compiler = [
    "swiftc",
    "-O",
    "-whole-module-optimization",
    "-target",
    target,
    path.join(projectRoot, "native", "readhop-copy.swift"),
    "-o",
  ];
  await execFileAsync("xcrun", [...compiler, helperPath, "-D", "READHOP_HELPER_TESTING"]);
  await execFileAsync("xcrun", [...compiler, productionHelper]);
});

after(() => fs.rm(helperPath, { force: true }));
after(() => fs.rm(productionHelper, { force: true }));

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "readhop-helper-test-"));
  const documentsPath = path.join(root, "Kindle", "documents");
  const sourcePath = path.join(root, "book.pdf");
  await fs.mkdir(documentsPath, { recursive: true });
  await fs.writeFile(sourcePath, "local helper copy");
  const sourceHash = crypto
    .createHash("sha256")
    .update("local helper copy")
    .digest("hex");
  return { root, documentsPath, sourcePath, sourceHash };
}

test("the native helper copies and verifies a local ebook without a permit", async (t) => {
  const files = await fixture();
  t.after(() => fs.rm(files.root, { recursive: true, force: true }));
  const destinationPath = path.join(files.documentsPath, "book.pdf");
  await copyWithHelper(helperPath, {
    sourcePath: files.sourcePath,
    destinationPath,
    documentsPath: files.documentsPath,
    sourceHash: files.sourceHash,
  });
  assert.equal(await fs.readFile(destinationPath, "utf8"), "local helper copy");
});

test("the native helper rejects a changed source hash", async (t) => {
  const files = await fixture();
  t.after(() => fs.rm(files.root, { recursive: true, force: true }));
  await assert.rejects(
    copyWithHelper(helperPath, {
      sourcePath: files.sourcePath,
      destinationPath: path.join(files.documentsPath, "book.pdf"),
      documentsPath: files.documentsPath,
      sourceHash: "0".repeat(64),
    }),
    (error) => error instanceof CopyHelperError && error.code === "SOURCE_CHANGED",
  );
  assert.deepEqual(await fs.readdir(files.documentsPath), []);
});

test("the production helper refuses a documents directory outside /Volumes", async (t) => {
  const files = await fixture();
  t.after(() => fs.rm(files.root, { recursive: true, force: true }));
  await assert.rejects(copyWithHelper(productionHelper, {
    ...files, destinationPath: path.join(files.documentsPath, "book.pdf"),
  }), { code: "DESTINATION_INVALID" });
  assert.deepEqual(await fs.readdir(files.documentsPath), []);
});

test("a missing or disconnected helper rejects without an uncaught pipe error", async () => {
  await assert.rejects(copyWithHelper(`${helperPath}-missing`, {}), CopyHelperError);
  const { Writable } = require("node:stream");
  await assert.rejects(copyWithHelper(helperPath, {}, {
    execFile() {
      return { stdin: new Writable({
        write(_data, _encoding, done) { done(new Error("broken pipe")); },
      }) };
    },
  }), { code: "COPY_FAILED" });
});

test("the native helper refuses a destination outside documents", async (t) => {
  const files = await fixture();
  t.after(() => fs.rm(files.root, { recursive: true, force: true }));
  await assert.rejects(
    copyWithHelper(helperPath, {
      sourcePath: files.sourcePath,
      destinationPath: path.join(files.root, "outside.pdf"),
      documentsPath: files.documentsPath,
      sourceHash: files.sourceHash,
    }),
    (error) => error instanceof CopyHelperError && error.code === "DESTINATION_INVALID",
  );
  await assert.rejects(fs.access(path.join(files.root, "outside.pdf")));
});

test("the native helper rejects malformed requests", async (t) => {
  const files = await fixture();
  t.after(() => fs.rm(files.root, { recursive: true, force: true }));
  await assert.rejects(
    copyWithHelper(helperPath, {
      sourcePath: files.sourcePath,
      destinationPath: path.join(files.documentsPath, "book.pdf"),
      documentsPath: files.documentsPath,
      sourceHash: "invalid",
    }),
    (error) => error instanceof CopyHelperError && error.code === "REQUEST_INVALID",
  );
});
