const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const port = Number.parseInt(process.argv[2], 10);
const documentsPath = process.argv[3];
assert.ok(
  Number.isInteger(port) && documentsPath,
  "usage: e2e-import-test.cjs PORT KINDLE_DOCUMENTS_PATH",
);

async function waitForTarget() {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const target = targets.find(
        (candidate) =>
          candidate.type === "page" &&
          /\/renderer\/index\.html(?:$|[?#])/.test(candidate.url),
      );
      if (target) return target;
    } catch {
      // The debugger endpoint may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Renderer target did not appear.");
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data.toString());
      const request = this.pending.get(message.id);
      if (!request) return;
      this.pending.delete(message.id);
      if (message.error) {
        request.reject(new Error(message.error.message));
      } else {
        request.resolve(message.result);
      }
    });
  }

  command(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out.`));
      }, 5_000);
      this.pending.set(id, {
        resolve(result) {
          clearTimeout(timer);
          resolve(result);
        },
        reject(error) {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  return { socket, client: new CdpClient(socket) };
}

async function evaluate(client, expression) {
  const result = await client.command("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text);
  }
  return result.result.value;
}

async function chooseFile(client, sourcePath) {
  const result = await client.command("Runtime.evaluate", {
    expression: 'document.querySelector("#file-input")',
  });
  await client.command("DOM.setFileInputFiles", {
    files: [sourcePath],
    objectId: result.result.objectId,
  });
}

async function waitForPhase(client, phase) {
  const deadline = Date.now() + 15_000;
  let state;
  while (Date.now() < deadline) {
    state = await evaluate(client, "window.jidu.getState()");
    if (!state.busy && state.activity?.phase === phase) return state;
    if (!state.busy && state.activity?.phase === "error") {
      throw new Error(
        `Import failed: ${state.activity.code} ${state.activity.message}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(
    `Timed out waiting for ${phase}; last phase was ${state?.activity?.phase}`,
  );
}

async function fileHash(filePath) {
  const contents = await fs.readFile(filePath);
  return crypto.createHash("sha256").update(contents).digest("hex");
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "jidu-e2e-"));
  const uniqueName = `Jidu-E2E-${crypto.randomUUID()}.pdf`;
  const sourcePath = path.join(root, uniqueName);
  const destinationPath = path.join(documentsPath, uniqueName);
  let socket;

  try {
    await fs.writeFile(
      sourcePath,
      Buffer.from(
        "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
      ),
    );
    const target = await waitForTarget();
    const connection = await connect(target);
    socket = connection.socket;
    const { client } = connection;
    await client.command("Network.enable");
    await client.command("Network.emulateNetworkConditions", {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    });

    const readyDeadline = Date.now() + 10_000;
    while (Date.now() < readyDeadline) {
      if (
        await evaluate(
          client,
          'document.documentElement.dataset.jiduReady === "true"',
        )
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await evaluate(
      client,
      `(() => {
        const select = document.querySelector("#language-select");
        select.value = "zh";
        select.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })()`,
    );
    const device = await evaluate(client, "(async () => (await window.jidu.getState()).device)()");
    assert.equal(device?.volumePath, path.dirname(documentsPath), "Unexpected target volume");
    await chooseFile(client, sourcePath);
    const imported = await waitForPhase(client, "done");
    assert.equal(Object.hasOwn(imported, "trial"), false);
    assert.equal(Object.hasOwn(imported, "account"), false);
    assert.equal(await fileHash(sourcePath), await fileHash(destinationPath));

    const importedUi = await evaluate(
      client,
      `({
        title: document.querySelector("#activity-title").textContent,
        message: document.querySelector("#activity-message").textContent,
        display: getComputedStyle(document.querySelector("#activity-card")).display
      })`,
    );
    assert.equal(importedUi.title, path.parse(uniqueName).name);
    assert.equal(importedUi.message, "已经可以在 Kindle 里阅读");
    assert.equal(importedUi.display, "flex");

    const japaneseUi = await evaluate(
      client,
      `(() => {
        const select = document.querySelector("#language-select");
        select.value = "ja";
        select.dispatchEvent(new Event("change", { bubbles: true }));
        return {
          title: document.querySelector("#activity-title").textContent,
          message: document.querySelector("#activity-message").textContent
        };
      })()`,
    );
    assert.equal(japaneseUi.title, path.parse(uniqueName).name);
    assert.equal(japaneseUi.message, "Kindleで読めるようになりました");

    await evaluate(
      client,
      `(() => {
        const select = document.querySelector("#language-select");
        select.value = "en";
        select.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })()`,
    );
    await chooseFile(client, sourcePath);
    const duplicate = await waitForPhase(client, "duplicate");
    assert.equal(Object.hasOwn(duplicate, "history"), false);
    assert.equal(await fileHash(destinationPath), await fileHash(sourcePath));

    const duplicateUi = await evaluate(
      client,
      `({
        title: document.querySelector("#activity-title").textContent,
        message: document.querySelector("#activity-message").textContent
      })`,
    );
    assert.equal(duplicateUi.title, path.parse(uniqueName).name);
    assert.equal(duplicateUi.message, "This book is already on your Kindle");

    for (let index = 2; index <= 5; index++) {
      const filename = uniqueName.replace(".pdf", `-${index}.pdf`);
      const source = path.join(root, filename);
      const target = path.join(documentsPath, filename);
      await fs.writeFile(source, `%PDF-1.4\n% ${index}\n%%EOF\n`);
      await chooseFile(client, source);
      const deadline = Date.now() + 10000;
      while ((await waitForPhase(client, "done")).activity.title !== path.parse(filename).name) {
        assert.ok(Date.now() < deadline, "The new transfer did not complete");
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.equal(await fileHash(target), await fileHash(source));
      await fs.rm(target);
    }

    process.stdout.write(
      "Five local imports with renderer offline, SHA-256, duplicate and language checks passed.\n",
    );
  } finally {
    if (socket) socket.close();
    await fs.rm(destinationPath, { force: true });
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
