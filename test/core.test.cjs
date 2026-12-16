const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  ImportError,
  assertSupportedBook,
  findKindles,
  importBook,
  sanitizeFilename,
} = require("../src/core.cjs");

async function makeFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "jidu-local-test-"));
  const volumesRoot = path.join(root, "Volumes");
  const kindleRoot = path.join(volumesRoot, "Kindle");
  const documentsPath = path.join(kindleRoot, "documents");
  await fs.mkdir(path.join(kindleRoot, "system"), { recursive: true });
  await fs.mkdir(documentsPath, { recursive: true });
  return {
    root,
    volumesRoot,
    kindle: {
      name: "Kindle",
      volumePath: kindleRoot,
      documentsPath,
    },
  };
}

async function copyBook(request) {
  await fs.copyFile(request.sourcePath, request.destinationPath);
}

test("findKindles ignores ordinary drives and detects a Kindle volume", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
  await fs.mkdir(path.join(fixture.volumesRoot, "Backup", "documents"), {
    recursive: true,
  });
  await fs.mkdir(path.join(fixture.volumesRoot, "Backup", "system"));
  await fs.mkdir(path.join(fixture.volumesRoot, "Kindle Backup", "documents"), { recursive: true });
  await fs.symlink(fixture.kindle.volumePath, path.join(fixture.volumesRoot, "Kindle link"));
  await fs.mkdir(path.join(fixture.volumesRoot, "Kindle 2", "system"), { recursive: true });
  await fs.symlink(fixture.kindle.documentsPath, path.join(fixture.volumesRoot, "Kindle 2", "documents"));
  const devices = await findKindles(fixture.volumesRoot);
  assert.equal(devices.length, 1);
  assert.equal(devices[0].name, "Kindle");
});

test("filenames and supported extensions are normalized safely", () => {
  assert.equal(
    sanitizeFilename('  样本:中文?  / 日本語.AZW3'),
    "样本 中文 日本語.azw3",
  );
  assert.equal(assertSupportedBook("/tmp/book.EPUB"), ".epub");
  assert.throws(
    () => assertSupportedBook("/tmp/book.txt"),
    (error) => error instanceof ImportError && error.code === "UNSUPPORTED_FORMAT",
  );
});

test("the Mac App Store policy rejects EPUB before conversion", () => {
  assert.throws(
    () => assertSupportedBook("/tmp/book.epub", { allowEpub: false }),
    (error) => error instanceof ImportError && error.code === "EPUB_UNAVAILABLE_MAS",
  );
  assert.equal(assertSupportedBook("/tmp/book.AZW3", { allowEpub: false }), ".azw3");
});

test("missing source and missing Kindle have distinct errors", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
  await assert.rejects(
    importBook({
      sourcePath: path.join(fixture.root, "missing.pdf"),
      kindle: fixture.kindle,
      copyBook,
    }),
    (error) => error instanceof ImportError && error.code === "FILE_MISSING",
  );
  const sourcePath = path.join(fixture.root, "book.pdf");
  await fs.writeFile(sourcePath, "book");
  await assert.rejects(
    importBook({ sourcePath, kindle: null, copyBook }),
    (error) => error instanceof ImportError && error.code === "KINDLE_MISSING",
  );
});

test("local import copies once, skips duplicates and saves no book history", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
  const sourcePath = path.join(fixture.root, "テスト书.azw3");
  await fs.writeFile(sourcePath, "test-book");
  const first = await importBook({
    sourcePath,
    kindle: fixture.kindle,
    copyBook,
  });
  const duplicate = await importBook({
    sourcePath,
    kindle: fixture.kindle,
    copyBook() {
      throw new Error("duplicate must not copy");
    },
  });
  assert.equal(first.status, "imported");
  assert.equal(duplicate.status, "duplicate");
  assert.deepEqual(await fs.readdir(fixture.kindle.documentsPath), ["テスト书.azw3"]);
  assert.equal(
    await fs.readFile(path.join(fixture.kindle.documentsPath, "テスト书.azw3"), "utf8"),
    "test-book",
  );
});

test("same filename with different contents gets a numbered destination", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
  const firstRoot = path.join(fixture.root, "first");
  const secondRoot = path.join(fixture.root, "second");
  await fs.mkdir(firstRoot);
  await fs.mkdir(secondRoot);
  const firstPath = path.join(firstRoot, "同名书.pdf");
  const secondPath = path.join(secondRoot, "同名书.pdf");
  await fs.writeFile(firstPath, "first");
  await fs.writeFile(secondPath, "second");
  const first = await importBook({
    sourcePath: firstPath,
    kindle: fixture.kindle,
    copyBook,
  });
  const second = await importBook({
    sourcePath: secondPath,
    kindle: fixture.kindle,
    copyBook,
  });
  assert.equal(path.basename(first.destinationPath), "同名书.pdf");
  assert.equal(path.basename(second.destinationPath), "同名书 (2).pdf");
});

test("an unavailable copy helper blocks the write", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
  const sourcePath = path.join(fixture.root, "book.pdf");
  await fs.writeFile(sourcePath, "book");
  await assert.rejects(
    importBook({
      sourcePath,
      kindle: fixture.kindle,
    }),
    (error) => error instanceof ImportError && error.code === "IMPORT_HELPER_REQUIRED",
  );
  assert.deepEqual(await fs.readdir(fixture.kindle.documentsPath), []);
});

test("five consecutive local imports work without a state file", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
  for (let i = 1; i <= 5; i++) {
    const sourcePath = path.join(fixture.root, `sample-${i}.mobi`);
    await fs.writeFile(sourcePath, String(i));
    const result = await importBook({ sourcePath, kindle: fixture.kindle, copyBook });
    assert.equal(result.status, "imported");
    assert.equal(await fs.readFile(result.destinationPath, "utf8"), String(i));
  }
  assert.equal((await fs.readdir(fixture.kindle.documentsPath)).length, 5);
  await assert.rejects(fs.access(path.join(fixture.root, "state.json")), { code: "ENOENT" });
});

test("conversion errors never create a Kindle file", async (t) => {
  const fixture = await makeFixture();
  t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
  const sourcePath = path.join(fixture.root, "sample.epub");
  await fs.writeFile(sourcePath, "fixture");
  for (const [message, code] of [["invalid", "CONVERSION_FAILED"], ["DRM", "DRM_PROTECTED"]]) {
    const converterPath = path.join(fixture.root, "fixture-converter");
    await fs.writeFile(converterPath, `#!/bin/sh\necho ${message} >&2\nexit 1\n`, { mode: 0o700 });
    await assert.rejects(importBook({ kindle: fixture.kindle, sourcePath, copyBook, converterPath }), { code });
    assert.deepEqual(await fs.readdir(fixture.kindle.documentsPath), []);
  }
});
