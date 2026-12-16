const crypto = require("node:crypto");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { findKindleAtPath } = require("./core.cjs");

function parseBookmark(value) {
  const version = value?.version;
  const volumePath = value?.volumePath;
  const accessPath = version === 2 ? value?.accessPath : volumePath;
  if (
    (version !== 1 && version !== 2) ||
    typeof volumePath !== "string" ||
    !path.isAbsolute(volumePath) ||
    typeof accessPath !== "string" ||
    !path.isAbsolute(accessPath) ||
    typeof value.bookmark !== "string" ||
    value.bookmark.length < 16 ||
    value.bookmark.length > 64 * 1024
  ) {
    return null;
  }
  return {
    version,
    volumePath: path.resolve(volumePath),
    accessPath: path.resolve(accessPath),
    bookmark: value.bookmark,
  };
}

function createMasKindleAccess(options = {}) {
  const enabled = Boolean(options.isMas);
  const app = options.app;
  const dialog = options.dialog;
  const storagePath = options.storagePath;
  const findKindle = options.findKindleAtPath || findKindleAtPath;
  const diagnostics =
    options.diagnostics ||
    (process.env.JIDU_MAS_DIAGNOSTICS === "1" ? console : null);
  let activeStop = null;
  let activePath = null;

  function diagnose(stage, details = {}) {
    diagnostics?.warn?.(`[ReadHop MAS] ${stage}`, details);
  }

  async function readBookmark() {
    try {
      return parseBookmark(JSON.parse(await fsp.readFile(storagePath, "utf8")));
    } catch {
      return null;
    }
  }

  async function writeBookmark(value) {
    await fsp.mkdir(path.dirname(storagePath), { recursive: true });
    const temporaryPath = `${storagePath}.${crypto.randomUUID()}.tmp`;
    await fsp.writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, {
      mode: 0o600,
    });
    await fsp.rename(temporaryPath, storagePath);
  }

  function release() {
    if (activeStop) activeStop();
    activeStop = null;
    activePath = null;
  }

  async function activate(record) {
    if (activeStop && activePath === record.volumePath) {
      return findKindle(record.volumePath);
    }
    release();
    let stop;
    try {
      stop = app.startAccessingSecurityScopedResource(record.bookmark);
      const kindle = await findKindle(record.volumePath);
      if (!kindle) {
        diagnose("kindle-not-found", { volumePath: record.volumePath });
        stop();
        return null;
      }
      activeStop = stop;
      activePath = record.volumePath;
      return kindle;
    } catch (error) {
      diagnose("bookmark-activation-failed", {
        name: error?.name,
        message: error?.message,
      });
      if (stop) stop();
      return null;
    }
  }

  async function restore() {
    if (!enabled) return null;
    const record = await readBookmark();
    return record ? activate(record) : null;
  }

  async function requestAccess(window, copy = {}) {
    if (!enabled) return { kindle: null, code: "NOT_MAS" };
    const result = await dialog.showOpenDialog(window, {
      title: copy.title,
      message: copy.message,
      buttonLabel: copy.buttonLabel,
      defaultPath: copy.defaultPath || "/Volumes/Kindle",
      properties: ["openDirectory"],
      securityScopedBookmarks: true,
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { kindle: null, code: "KINDLE_ACCESS_CANCELLED" };
    }
    const accessPath = path.resolve(result.filePaths[0]);
    const volumePath =
      path.basename(accessPath).toLowerCase() === "documents"
        ? path.dirname(accessPath)
        : accessPath;
    const bookmark = result.bookmarks?.[0];
    diagnose("dialog-result", {
      volumePath,
      accessPath,
      bookmarkType: typeof bookmark,
      bookmarkLength: bookmark?.length,
      bookmarkConstructor: bookmark?.constructor?.name,
    });
    const record = parseBookmark({
      version: 2,
      volumePath,
      accessPath,
      bookmark,
    });
    if (!record) {
      diagnose("bookmark-invalid");
      return { kindle: null, code: "KINDLE_ACCESS_INVALID" };
    }
    const activated = await activate(record);
    if (!activated) {
      return { kindle: null, code: "KINDLE_ACCESS_INVALID" };
    }
    try {
      await writeBookmark(record);
    } catch (error) {
      diagnose("bookmark-save-failed", {
        name: error?.name,
        message: error?.message,
      });
      release();
      return { kindle: null, code: "KINDLE_ACCESS_INVALID" };
    }
    return { kindle: activated, code: null };
  }

  return {
    isEnabled: () => enabled,
    release,
    requestAccess,
    restore,
  };
}

module.exports = { createMasKindleAccess, parseBookmark };
