const path = require("node:path");
const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Tray,
} = require("electron");
const {
  ImportError,
  assertSupportedBook,
  findEbookConvert,
  findKindles,
  importBook,
} = require("./core.cjs");
const { ejectVolume } = require("./device.cjs");
const { normalizeLocale, translate } = require("./renderer/i18n.js");
const { createMasKindleAccess } = require("./mas-kindle-access.cjs");
const { copyWithHelper } = require("./copy-helper.cjs");

const POLL_INTERVAL_MS = 2500;
const isMacAppStore = Boolean(process.mas);

let mainWindow;
let tray;
let pollTimer;
let currentKindle = null;
let multipleDevices = false;
let hasConverter = false;
let pendingBook = null;
let busy = false;
let ejecting = false;
let lastActivity = { phase: "idle" };
let appLocale = "en";

const kindleAccess = createMasKindleAccess({
  isMas: isMacAppStore,
  app,
  dialog,
  storagePath: path.join(app.getPath("userData"), "kindle-access.json"),
});

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();

function makeTrayIcon() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36">
      <g fill="none" stroke="#000" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M7 6.5h8.5c2.1 0 3.5 1.2 3.5 3.2v19.8c0-2-1.4-3.2-3.5-3.2H7z"/>
        <path d="M29 6.5h-6.5c-2.1 0-3.5 1.2-3.5 3.2v19.8c0-2 1.4-3.2 3.5-3.2H29z"/>
        <path d="M19 11v10m-4-4 4 4 4-4"/>
      </g>
    </svg>`;
  const icon = nativeImage
    .createFromDataURL(
      `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
    )
    .resize({ width: 18, height: 18 });
  icon.setTemplateImage(true);
  return icon;
}

function trayCopy(key) {
  return translate(appLocale, key);
}

function updateRuntimeBrand() {
  const brandName = trayCopy("brandName");
  app.setName(brandName);
  if (tray) tray.setToolTip(brandName);
}

function showTrayMenu() {
  const menu = Menu.buildFromTemplate([
    { label: trayCopy("trayOpen"), click: showWindow },
    { type: "separator" },
    {
      label: trayCopy("trayQuit"),
      click() {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.popUpContextMenu(menu);
}

function publicState() {
  return {
    device: currentKindle
      ? { name: currentKindle.name, volumePath: currentKindle.volumePath }
      : null,
    pendingBook: pendingBook ? path.basename(pendingBook) : null,
    busy: busy || ejecting,
    ejecting,
    activity: lastActivity,
    distribution: {
      channel: isMacAppStore ? "mac-app-store" : "direct",
      multipleDevices,
      supportedExtensions: !hasConverter
        ? ["mobi", "azw3", "pdf"]
        : ["epub", "mobi", "azw3", "pdf"],
    },
  };
}

async function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("jidu:state", publicState());
}

function positionWindow() {
  if (!mainWindow || !tray) return;
  const trayBounds = tray.getBounds();
  const windowBounds = mainWindow.getBounds();
  const x = Math.round(
    trayBounds.x + trayBounds.width / 2 - windowBounds.width / 2,
  );
  const y = Math.round(trayBounds.y + trayBounds.height + 7);
  mainWindow.setPosition(x, y, false);
}

function showWindow() {
  positionWindow();
  mainWindow.show();
  mainWindow.focus();
}

function toggleWindow() {
  if (mainWindow.isVisible()) mainWindow.hide();
  else showWindow();
}

async function detectKindle() {
  if (busy || ejecting) return;
  const devices = isMacAppStore
    ? [await kindleAccess.restore()].filter(Boolean)
    : await findKindles();
  const converterAvailable = !isMacAppStore && Boolean(await findEbookConvert());
  if (busy || ejecting) return;
  const nextKindle = devices.length === 1 ? devices[0] : null;
  const changed = currentKindle?.volumePath !== nextKindle?.volumePath ||
    multipleDevices !== (devices.length > 1) || hasConverter !== converterAvailable;
  multipleDevices = devices.length > 1;
  hasConverter = converterAvailable;
  currentKindle = nextKindle;

  if (changed) {
    if (multipleDevices && pendingBook) {
      pendingBook = null;
      lastActivity = { phase: "error", messageKey: "error.MULTIPLE_DEVICES" };
    }
    if (
      currentKindle &&
      (lastActivity.phase === "waiting" || lastActivity.phase === "ejected")
    ) {
      lastActivity = {
        phase: "ready",
        messageKey: "message.connected",
        variables: { name: currentKindle.name },
      };
    }
    await broadcastState();
  }

  if (currentKindle && pendingBook && !busy) {
    const queuedBook = pendingBook;
    pendingBook = null;
    await runImport(queuedBook);
  }
}

async function runImport(sourcePath) {
  if (busy || ejecting) return;
  busy = true;
  lastActivity = {
    phase: "preparing",
    messageKey: "message.preparing",
  };
  await broadcastState();

  try {
    const copyHelperPath = app.isPackaged
      ? path.join(process.resourcesPath, "readhop-copy")
      : path.join(__dirname, "..", "build", "bin", "readhop-copy");
    const result = await importBook({
      sourcePath,
      kindle: currentKindle,
      async copyBook(request) {
        try {
          await copyWithHelper(copyHelperPath, request);
        } catch (error) {
          throw new ImportError(
            error.code || "COPY_FAILED",
            error.message || "无法写入 Kindle。",
            error,
          );
        }
      },
      onProgress(progress) {
        lastActivity = progress;
        void broadcastState();
      },
    });

    lastActivity =
      result.status === "duplicate"
        ? {
            phase: "duplicate",
            messageKey: "message.duplicate",
            title: result.title,
          }
        : {
            phase: "done",
            messageKey: "message.done",
            title: result.title,
          };
  } catch (error) {
    const importError =
      error instanceof ImportError
        ? error
        : new ImportError("UNKNOWN", "导入没有完成，请再试一次。", error);
    lastActivity = {
      phase: "error",
      code: importError.code,
      message: importError.message,
      messageKey: `error.${importError.code}`,
    };
  } finally {
    busy = false;
    await broadcastState();
  }
}

async function queueImport(sourcePath) {
  if (busy || ejecting) return;
  try {
    assertSupportedBook(sourcePath, { allowEpub: !isMacAppStore });
  } catch (error) {
    lastActivity = {
      phase: "error",
      code: error.code,
      message: error.message,
      messageKey: `error.${error.code}`,
    };
    await broadcastState();
    return;
  }

  await detectKindle();
  if (busy || ejecting) return;
  if (multipleDevices) {
    pendingBook = null;
    lastActivity = { phase: "error", messageKey: "error.MULTIPLE_DEVICES" };
    await broadcastState();
    return;
  }
  if (!hasConverter && path.extname(sourcePath).toLowerCase() === ".epub") {
    lastActivity = { phase: "error", code: "CALIBRE_MISSING", messageKey: "error.CALIBRE_MISSING" };
    await broadcastState();
    return;
  }
  if (!currentKindle && isMacAppStore) {
    const access = await kindleAccess.requestAccess(mainWindow, {
      title: trayCopy("kindleAccessTitle"),
      message: trayCopy("kindleAccessMessage"),
      buttonLabel: trayCopy("kindleAccessButton"),
      defaultPath: "/Volumes/Kindle/documents",
    });
    if (access.kindle) {
      currentKindle = access.kindle;
      await broadcastState();
    } else {
      pendingBook = null;
      lastActivity = {
        phase: "error",
        code: access.code,
        messageKey: `error.${access.code}`,
      };
      await broadcastState();
      return;
    }
  }

  if (!currentKindle) {
    pendingBook = sourcePath;
    lastActivity = {
      phase: "waiting",
      messageKey: "message.waiting",
      title: path.parse(sourcePath).name,
    };
    await broadcastState();
    return;
  }

  await runImport(sourcePath);
}

async function ejectKindle() {
  if (ejecting) return { ok: true, pending: true };
  if (!currentKindle || busy) return { ok: false };

  const volumePath = currentKindle.volumePath;
  ejecting = true;
  lastActivity = {
    phase: "ejecting",
    messageKey: "message.ejecting",
  };
  await broadcastState();

  let result;
  try {
    await ejectVolume(
      volumePath,
      isMacAppStore
        ? { helperPath: path.join(process.resourcesPath, "readhop-eject") }
        : undefined,
    );
    if (isMacAppStore) kindleAccess.release();
    currentKindle = null;
    lastActivity = {
      phase: "ejected",
      titleKey: "activity.ejected",
      messageKey: "message.ejected",
    };
    result = { ok: true };
  } catch {
    lastActivity = {
      phase: "error",
      code: "EJECT_FAILED",
      messageKey: "error.EJECT_FAILED",
    };
    result = { ok: false };
  } finally {
    ejecting = false;
    await broadcastState();
  }
  return result;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 390,
    height: 590,
    minWidth: 390,
    minHeight: 540,
    maxWidth: 430,
    show: false,
    frame: false,
    resizable: true,
    transparent: false,
    vibrancy: "under-window",
    visualEffectState: "active",
    backgroundColor: "#fffbf5",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.on("close", (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

if (gotSingleInstanceLock) {
  app.on("second-instance", showWindow);
  app.on("activate", () => {
    if (mainWindow && !mainWindow.isDestroyed()) showWindow();
  });

  app.whenReady().then(async () => {
    appLocale = normalizeLocale(app.getLocale());
    hasConverter = !isMacAppStore && Boolean(await findEbookConvert());
    updateRuntimeBrand();
    if (app.dock) app.dock.hide();

    createWindow();
    tray = new Tray(makeTrayIcon());
    updateRuntimeBrand();
    tray.on("click", toggleWindow);
    tray.on("right-click", showTrayMenu);

    ipcMain.handle("jidu:get-state", publicState);
    ipcMain.handle("jidu:import-file", (_event, sourcePath) =>
      queueImport(sourcePath),
    );
    ipcMain.handle("jidu:eject", ejectKindle);
    ipcMain.handle("jidu:set-locale", (_event, locale) => {
      appLocale = normalizeLocale(locale);
      updateRuntimeBrand();
      return { ok: true, locale: appLocale };
    });
    ipcMain.handle("jidu:quit", () => {
      app.isQuitting = true;
      app.quit();
    });

    await broadcastState();
    await detectKindle();
    pollTimer = setInterval(() => {
      void detectKindle();
    }, POLL_INTERVAL_MS);
    showWindow();
  });
}

app.on("before-quit", () => {
  app.isQuitting = true;
  if (pollTimer) clearInterval(pollTimer);
  kindleAccess.release();
});

app.on("window-all-closed", () => {
  // The menu bar app stays alive until the user explicitly quits.
});
