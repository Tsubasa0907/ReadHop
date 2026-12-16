const assert = require("node:assert/strict");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createMasKindleAccess } = require("../src/mas-kindle-access.cjs");

async function fixture() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "readhop-mas-"));
  const volumePath = path.join(root, "Kindle");
  await fsp.mkdir(path.join(volumePath, "documents"), { recursive: true });
  await fsp.mkdir(path.join(volumePath, "system"));
  return {
    root,
    volumePath,
    storagePath: path.join(root, "state", "kindle-access.json"),
  };
}

test("cancelling access preserves no pending permission or bookmark", async (t) => {
  const data = await fixture();
  t.after(() => fsp.rm(data.root, { recursive: true, force: true }));
  const access = createMasKindleAccess({
    isMas: true, storagePath: data.storagePath,
    dialog: { async showOpenDialog() { return { canceled: true }; } },
  });
  assert.equal((await access.requestAccess(null)).code, "KINDLE_ACCESS_CANCELLED");
  assert.equal(await access.restore(), null);
  await assert.rejects(fsp.access(data.storagePath));
});

test("MAS asks once, stores a security bookmark, and restores it", async (t) => {
  const data = await fixture();
  t.after(() => fsp.rm(data.root, { recursive: true, force: true }));
  let dialogCalls = 0;
  let starts = 0;
  let stops = 0;
  const options = {
    isMas: true,
    storagePath: data.storagePath,
    app: {
      startAccessingSecurityScopedResource(bookmark) {
        assert.equal(bookmark, "B".repeat(32));
        starts += 1;
        return () => { stops += 1; };
      },
    },
    dialog: {
      async showOpenDialog(_window, config) {
        dialogCalls += 1;
        assert.equal(config.securityScopedBookmarks, true);
        assert.deepEqual(config.properties, ["openDirectory"]);
        return {
          canceled: false,
          filePaths: [data.volumePath],
          bookmarks: ["B".repeat(32)],
        };
      },
    },
  };
  const first = createMasKindleAccess(options);
  const granted = await first.requestAccess(null, { buttonLabel: "Allow" });
  assert.equal(granted.kindle.name, "Kindle");
  first.release();
  const second = createMasKindleAccess(options);
  const restored = await second.restore();
  assert.equal(restored.documentsPath, path.join(data.volumePath, "documents"));
  assert.equal(dialogCalls, 1);
  assert.equal(starts, 2);
  second.release();
  assert.equal(stops, 2);
});

test("ordinary folders are rejected and no bookmark is stored", async (t) => {
  const data = await fixture();
  t.after(() => fsp.rm(data.root, { recursive: true, force: true }));
  const ordinary = path.join(data.root, "Documents");
  await fsp.mkdir(ordinary);
  const access = createMasKindleAccess({
    isMas: true,
    storagePath: data.storagePath,
    app: { startAccessingSecurityScopedResource() { throw new Error(); } },
    dialog: {
      async showOpenDialog() {
        return {
          canceled: false,
          filePaths: [ordinary],
          bookmarks: ["B".repeat(32)],
        };
      },
    },
  });
  const result = await access.requestAccess(null);
  assert.equal(result.code, "KINDLE_ACCESS_INVALID");
  await assert.rejects(fsp.access(data.storagePath));
});

test("MAS activates the security bookmark before inspecting the Kindle", async (t) => {
  const data = await fixture();
  t.after(() => fsp.rm(data.root, { recursive: true, force: true }));
  let accessing = false;
  const access = createMasKindleAccess({
    isMas: true,
    storagePath: data.storagePath,
    app: {
      startAccessingSecurityScopedResource() {
        accessing = true;
        return () => { accessing = false; };
      },
    },
    async findKindleAtPath(volumePath) {
      assert.equal(accessing, true);
      return {
        name: "Kindle",
        volumePath,
        documentsPath: path.join(volumePath, "documents"),
      };
    },
    dialog: {
      async showOpenDialog() {
        return {
          canceled: false,
          filePaths: [data.volumePath],
          bookmarks: ["B".repeat(32)],
        };
      },
    },
  });

  const result = await access.requestAccess(null);
  assert.equal(result.kindle.name, "Kindle");
  assert.equal(accessing, true);
  access.release();
  assert.equal(accessing, false);
});

test("MAS stores a documents bookmark while retaining the Kindle volume root", async (t) => {
  const data = await fixture();
  t.after(() => fsp.rm(data.root, { recursive: true, force: true }));
  const documentsPath = path.join(data.volumePath, "documents");
  const access = createMasKindleAccess({
    isMas: true,
    storagePath: data.storagePath,
    app: {
      startAccessingSecurityScopedResource() {
        return () => {};
      },
    },
    dialog: {
      async showOpenDialog(_window, config) {
        assert.equal(config.defaultPath, documentsPath);
        return {
          canceled: false,
          filePaths: [documentsPath],
          bookmarks: ["B".repeat(32)],
        };
      },
    },
  });

  const result = await access.requestAccess(null, { defaultPath: documentsPath });
  assert.equal(result.kindle.volumePath, data.volumePath);
  const stored = JSON.parse(await fsp.readFile(data.storagePath, "utf8"));
  assert.equal(stored.version, 2);
  assert.equal(stored.volumePath, data.volumePath);
  assert.equal(stored.accessPath, documentsPath);
});
