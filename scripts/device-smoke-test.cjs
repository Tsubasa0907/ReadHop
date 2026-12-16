const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { copyWithHelper } = require("../src/copy-helper.cjs");
const {
  findEbookConvert,
  findKindles,
  importBook,
} = require("../src/core.cjs");

const execFileAsync = promisify(execFile);

async function fileHash(filePath) {
  const contents = await fs.readFile(filePath);
  return crypto.createHash("sha256").update(contents).digest("hex");
}

async function createEpub(root, uniqueName) {
  const sourceRoot = path.join(root, "epub-source");
  const metaInf = path.join(sourceRoot, "META-INF");
  const contentRoot = path.join(sourceRoot, "OEBPS");
  const epubPath = path.join(root, `${uniqueName}.epub`);

  await fs.mkdir(metaInf, { recursive: true });
  await fs.mkdir(contentRoot, { recursive: true });
  await fs.writeFile(
    path.join(sourceRoot, "mimetype"),
    "application/epub+zip",
  );
  await fs.writeFile(
    path.join(metaInf, "container.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
  );
  await fs.writeFile(
    path.join(contentRoot, "content.opf"),
    `<?xml version="1.0" encoding="UTF-8"?>
<package version="2.0" unique-identifier="book-id" xmlns="http://www.idpf.org/2007/opf">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Jidu Device QA</dc:title>
    <dc:language>en</dc:language>
    <dc:identifier id="book-id">urn:uuid:${crypto.randomUUID()}</dc:identifier>
  </metadata>
  <manifest>
    <item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="chapter"/>
  </spine>
</package>
`,
  );
  await fs.writeFile(
    path.join(contentRoot, "chapter.xhtml"),
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>Jidu Device QA</title></head>
  <body><h1>Jidu Device QA</h1><p>USB transfer verification.</p></body>
</html>
`,
  );

  await execFileAsync(
    "/usr/bin/zip",
    ["-X0", epubPath, "mimetype"],
    { cwd: sourceRoot },
  );
  await execFileAsync(
    "/usr/bin/zip",
    ["-Xr9D", epubPath, "META-INF", "OEBPS"],
    { cwd: sourceRoot },
  );
  return epubPath;
}

async function main() {
  const kindles = await findKindles(process.env.JIDU_VOLUMES_ROOT || "/Volumes");
  assert.equal(kindles.length, 1, "Connect exactly one USB Kindle.");

  const kindle = kindles[0];
  const converterPath = await findEbookConvert();
  assert.ok(converterPath, "Calibre ebook-convert was not found.");

  const root = await fs.mkdtemp(path.join(os.tmpdir(), "jidu-device-test-"));
  const helper = path.join(__dirname, "..", "build", "bin", "readhop-copy");
  await fs.access(helper, fs.constants.X_OK);
  const copyBook = (request) => copyWithHelper(helper, request);
  const uniqueName = `Jidu-Device-QA-${crypto.randomUUID()}`;
  const createdDestinations = [];

  try {
    const pdfPath = path.join(root, `${uniqueName}.pdf`);
    await fs.writeFile(
      pdfPath,
      Buffer.from(
        "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
      ),
    );
    const pdfResult = await importBook({
      sourcePath: pdfPath,
      kindle,
      copyBook,
    });
    assert.equal(pdfResult.status, "imported");
    createdDestinations.push(pdfResult.destinationPath);
    assert.equal(
      await fileHash(pdfPath),
      await fileHash(pdfResult.destinationPath),
    );

    const duplicate = await importBook({
      sourcePath: pdfPath,
      kindle,
      copyBook,
    });
    assert.equal(duplicate.status, "duplicate");
    assert.equal(duplicate.destinationPath, pdfResult.destinationPath);

    const epubPath = await createEpub(root, uniqueName);
    const progressPhases = [];
    const epubResult = await importBook({
      sourcePath: epubPath,
      kindle,
      copyBook,
      converterPath,
      onProgress(progress) {
        progressPhases.push(progress.phase);
      },
    });
    assert.equal(epubResult.status, "imported");
    createdDestinations.push(epubResult.destinationPath);
    assert.equal(epubResult.converted, true);
    assert.equal(path.extname(epubResult.destinationPath), ".azw3");
    assert.ok((await fs.stat(epubResult.destinationPath)).size > 0);
    assert.ok(progressPhases.includes("converting"));

    await execFileAsync("/bin/sync");
    process.stdout.write(
      `Device verification passed: ${kindle.volumePath}\n` +
        "PDF copy/hash/duplicate: passed\n" +
        "EPUB/Calibre/AZW3 copy: passed\n",
    );
  } finally {
    for (const destinationPath of createdDestinations) {
      await fs.rm(destinationPath, { force: true });
    }
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
