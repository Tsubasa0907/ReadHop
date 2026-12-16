const assert = require("node:assert/strict");

const port = Number.parseInt(process.argv[2], 10);
const finalLocale = process.argv[3] || "en";
assert.ok(
  Number.isInteger(port) && ["zh", "ja", "en"].includes(finalLocale),
  "usage: visual-snapshot-test.cjs PORT [zh|ja|en]",
);

async function waitForTarget() {
  const deadline = Date.now() + 15_000;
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
      // The installed renderer may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Installed renderer target did not appear.");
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
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }

  command(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${method} timed out.`)),
        10_000,
      );
      this.pending.set(id, {
        resolve(value) {
          clearTimeout(timer);
          resolve(value);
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
  const result = await client.command("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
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

    const expectedBrands = { zh: "即读", ja: "ReadHop", en: "ReadHop" };
    for (const locale of ["zh", "ja", "en"]) {
      const snapshot = await evaluate(
        client,
        `(() => {
          const select = document.querySelector("#language-select");
          select.value = ${JSON.stringify(locale)};
          select.dispatchEvent(new Event("change", { bubbles: true }));
          return {
            brand: document.querySelector("h1").textContent,
            eyebrow: document.querySelector(".eyebrow").textContent,
            width: window.innerWidth,
            height: window.innerHeight,
            scrollY: window.scrollY,
            scrollWidth: document.documentElement.scrollWidth,
            scrollHeight: document.documentElement.scrollHeight,
            bodyScrollWidth: document.body.scrollWidth,
            bodyScrollHeight: document.body.scrollHeight,
            headerTop: document.querySelector(".app-header").getBoundingClientRect().top
          };
        })()`,
      );
      assert.equal(snapshot.brand, expectedBrands[locale]);
      assert.equal(snapshot.eyebrow, "READHOP FOR KINDLE");
      assert.ok(snapshot.scrollWidth <= snapshot.width);
      assert.ok(snapshot.scrollHeight <= snapshot.height);
      assert.ok(snapshot.bodyScrollWidth <= snapshot.width);
      assert.ok(snapshot.bodyScrollHeight <= snapshot.height);
      assert.equal(snapshot.scrollY, 0);
      assert.ok(snapshot.headerTop >= 0);

    }
    await evaluate(
      client,
      `(() => {
        const select = document.querySelector("#language-select");
        select.value = ${JSON.stringify(finalLocale)};
        select.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })()`,
    );
  } finally {
    socket.close();
  }

  process.stdout.write(
    "Installed app layout has no overflow and uses locale-specific branding.\n",
  );
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
