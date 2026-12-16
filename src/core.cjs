const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);
const SUPPORTED_EXTENSIONS = new Set([".epub", ".mobi", ".azw3", ".pdf"]);

class ImportError extends Error {
  constructor(code, message, cause) {
    super(message, { cause });
    this.name = "ImportError";
    this.code = code;
  }
}

async function pathExists(targetPath) {
  try {
    await fsp.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(targetPath) {
  try {
    return (await fsp.stat(targetPath)).isDirectory();
  } catch {
    return false;
  }
}

async function findKindles(volumesRoot = "/Volumes") {
  let entries;
  try {
    entries = await fsp.readdir(volumesRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const results = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const volumePath = path.join(volumesRoot, entry.name);
    const kindle = await findKindleAtPath(volumePath);
    if (kindle) results.push(kindle);
  }

  return results.sort((left, right) => right.score - left.score);
}

async function findKindleAtPath(volumePath) {
  const normalizedPath = path.resolve(String(volumePath || ""));
  const name = path.basename(normalizedPath);
  const documentsPath = path.join(normalizedPath, "documents");
  const documents = await fsp.lstat(documentsPath).catch(() => null);
  if (!documents?.isDirectory()) return null;

  const lowerName = name.toLowerCase();
  const exactName = lowerName === "kindle";
  const namedKindle = lowerName.includes("kindle");
  const markerPaths = [
    path.join(normalizedPath, "system"),
    path.join(normalizedPath, "audible"),
    path.join(normalizedPath, ".active_content_sandbox"),
  ];
  const markerCount = (
    await Promise.all(markerPaths.map((markerPath) => pathExists(markerPath)))
  ).filter(Boolean).length;

  if (!exactName && !(namedKindle && markerCount > 0) && markerCount < 2) return null;

  return {
    name,
    volumePath: normalizedPath,
    documentsPath,
    score: (exactName ? 100 : namedKindle ? 70 : 0) + markerCount * 10,
  };
}

function assertSupportedBook(sourcePath, options = {}) {
  const extension = path.extname(sourcePath).toLowerCase();
  if (extension === ".epub" && options.allowEpub === false) {
    throw new ImportError(
      "EPUB_UNAVAILABLE_MAS",
      "Mac App Store 版暂不支持 EPUB，请使用 MOBI、AZW3 或 PDF。",
    );
  }
  if (!SUPPORTED_EXTENSIONS.has(extension)) {
    throw new ImportError(
      "UNSUPPORTED_FORMAT",
      "目前支持 EPUB、MOBI、AZW3 和 PDF。",
    );
  }
  return extension;
}

function sanitizeFilename(filename) {
  const normalized = filename
    .normalize("NFC")
    .replace(/[\\/]/g, " ");
  const parsed = path.parse(normalized);
  const cleanName = parsed.name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
  const cleanExtension = parsed.ext.toLowerCase().replace(/[^a-z0-9.]/g, "");
  return `${cleanName || "未命名电子书"}${cleanExtension}`;
}

async function findEbookConvert() {
  const candidates = [
    "/Applications/calibre.app/Contents/MacOS/ebook-convert",
    "/opt/homebrew/bin/ebook-convert",
    "/usr/local/bin/ebook-convert",
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      await fsp.access(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // Keep looking for a usable Calibre installation.
    }
  }
  return null;
}

async function prepareBook(sourcePath, options = {}) {
  const extension = assertSupportedBook(sourcePath);
  if (extension !== ".epub") {
    return { outputPath: sourcePath, cleanupPath: null, converted: false };
  }

  const converterPath = options.converterPath || (await findEbookConvert());
  if (!converterPath) {
    throw new ImportError(
      "CALIBRE_MISSING",
      "导入 EPUB 需要 Calibre。请先安装 Calibre，再重新拖入。",
    );
  }

  options.onProgress?.({
    phase: "converting",
    message: "正在转换为 Kindle 格式…",
    messageKey: "message.converting",
  });

  const tempDirectory = await fsp.mkdtemp(path.join(os.tmpdir(), "jidu-"));
  const outputName = `${path.parse(sourcePath).name}.azw3`;
  const outputPath = path.join(tempDirectory, sanitizeFilename(outputName));
  const calibreConfig = path.join(tempDirectory, "calibre");
  try {
    await fsp.mkdir(calibreConfig, { recursive: true });
    await execFileAsync(
      converterPath,
      [sourcePath, outputPath, "--output-profile", "kindle_pw3"],
      {
        env: {
          ...process.env,
          CALIBRE_CONFIG_DIRECTORY: calibreConfig,
        },
        maxBuffer: 20 * 1024 * 1024,
      },
    );
  } catch (error) {
    await fsp.rm(tempDirectory, { recursive: true, force: true });
    const details = `${error?.stdout || ""}\n${error?.stderr || ""}`.toLowerCase();
    if (details.includes("drm") || details.includes("encrypted")) {
      throw new ImportError(
        "DRM_PROTECTED",
        "这本书带有 DRM 保护，无法通过即读转换。",
        error,
      );
    }
    throw new ImportError(
      "CONVERSION_FAILED",
      "电子书转换失败。原文件可能已损坏或格式不受支持。",
      error,
    );
  }

  return { outputPath, cleanupPath: tempDirectory, converted: true };
}

async function sha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

async function resolveDestination(documentsPath, filename, sourceHash) {
  const parsed = path.parse(sanitizeFilename(filename));
  for (let index = 1; index < 1000; index += 1) {
    const suffix = index === 1 ? "" : ` (${index})`;
    const candidate = path.join(
      documentsPath,
      `${parsed.name}${suffix}${parsed.ext}`,
    );

    if (!(await pathExists(candidate))) {
      return { destinationPath: candidate, duplicate: false };
    }

    try {
      if ((await sha256(candidate)) === sourceHash) {
        return { destinationPath: candidate, duplicate: true };
      }
    } catch {
      // A damaged or unreadable file should not block a fresh import.
    }
  }

  throw new ImportError(
    "NAME_COLLISION",
    "Kindle 中存在太多同名文件，请先整理后再试。",
  );
}

async function importBook({
  sourcePath,
  kindle,
  converterPath,
  copyBook,
  onProgress,
}) {
  assertSupportedBook(sourcePath);
  if (!(await pathExists(sourcePath))) {
    throw new ImportError("FILE_MISSING", "找不到这本电子书，请重新拖入。");
  }
  if (!kindle || !(await isDirectory(kindle.documentsPath))) {
    throw new ImportError("KINDLE_MISSING", "还没有检测到 Kindle。");
  }

  onProgress?.({
    phase: "preparing",
    message: "正在检查电子书…",
    messageKey: "message.preparing",
  });
  let prepared;
  try {
    prepared = await prepareBook(sourcePath, {
      converterPath,
      onProgress,
    });

    const sourceHash = await sha256(prepared.outputPath);
    const desiredName = sanitizeFilename(path.basename(prepared.outputPath));
    const destination = await resolveDestination(
      kindle.documentsPath,
      desiredName,
      sourceHash,
    );

    if (destination.duplicate) {
      return {
        status: "duplicate",
        title: path.parse(desiredName).name,
        destinationPath: destination.destinationPath,
      };
    }

    if (typeof copyBook !== "function") {
      throw new ImportError(
        "IMPORT_HELPER_REQUIRED",
        "导入组件不可用，请重新安装即读。",
      );
    }

    onProgress?.({
      phase: "copying",
      message: "正在写入 Kindle…",
      messageKey: "message.copying",
    });

    await copyBook({
      sourcePath: prepared.outputPath,
      destinationPath: destination.destinationPath,
      documentsPath: kindle.documentsPath,
      sourceHash,
    });
    onProgress?.({
      phase: "verifying",
      message: "正在完成校验…",
      messageKey: "message.verifying",
    });

    return {
      status: "imported",
      title: path.parse(desiredName).name,
      destinationPath: destination.destinationPath,
      converted: prepared.converted,
    };
  } finally {
    if (prepared?.cleanupPath) {
      await fsp.rm(prepared.cleanupPath, { recursive: true, force: true });
    }
  }
}

module.exports = {
  ImportError,
  SUPPORTED_EXTENSIONS,
  assertSupportedBook,
  findEbookConvert,
  findKindleAtPath,
  findKindles,
  importBook,
  sanitizeFilename,
};
