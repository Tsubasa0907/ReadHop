const assert = require("node:assert/strict");
const fs = require("node:fs/promises");

const port = Number.parseInt(process.argv[2], 10);
assert.ok(Number.isInteger(port), "usage: eject-ui-test.cjs PORT");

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
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(new Error(message.error.message));
      } else {
        pending.resolve(message.result);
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
      }, 10_000);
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

async function evaluate(client, expression) {
  const response = await client.command("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.text);
  }
  return response.result.value;
}

async function waitForEjectedState(client) {
  const deadline = Date.now() + 10_000;
  let state;
  while (Date.now() < deadline) {
    state = await evaluate(client, "window.jidu.getState()");
    if (!state.device && state.activity?.phase === "ejected") return state;
    if (state.activity?.phase === "error") {
      throw new Error(`${state.activity.code}: ${state.activity.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `Timed out waiting for ejected state; last phase: ${state?.activity?.phase}`,
  );
}

async function main() {
  const target = await waitForTarget();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  const client = new CdpClient(socket);

  try {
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
    const initial = await evaluate(client, "window.jidu.getState()");
    assert.ok(initial.device, "A mounted Kindle is required for this test.");
    const volumePath = initial.device.volumePath;

    const results = await evaluate(
      client,
      "Promise.all([window.jidu.eject(), window.jidu.eject()])",
    );
    assert.equal(results[0].ok, true);
    assert.equal(results[1].ok, true);
    assert.ok(results.some((result) => result.pending === true));

    await waitForEjectedState(client);
    const ui = await evaluate(
      client,
      `({
        title: document.querySelector("#activity-title").textContent,
        message: document.querySelector("#activity-message").textContent,
        display: getComputedStyle(document.querySelector("#activity-card")).display,
        hasError: document.querySelector("#activity-card").classList.contains("error")
      })`,
    );
    assert.deepEqual(ui, {
      title: "已安全弹出",
      message: "现在可以拔下 Kindle 数据线",
      display: "flex",
      hasError: false,
    });
    await assert.rejects(fs.access(volumePath));

    process.stdout.write(
      "Real-device concurrent eject and success UI verification passed.\n",
    );
  } finally {
    socket.close();
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
