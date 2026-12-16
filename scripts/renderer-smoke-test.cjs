const assert = require("node:assert/strict");
const { findEbookConvert } = require("../src/core.cjs");

const port = Number.parseInt(process.argv[2], 10);
const startupTimeoutSeconds = Number.parseInt(process.argv[3] || "10", 10);
assert.ok(Number.isInteger(port), "usage: renderer-smoke-test.cjs PORT");

async function waitForTarget() {
  const deadline = Date.now() + startupTimeoutSeconds * 1_000;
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

async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Renderer evaluation timed out.")), 5000);
      socket.addEventListener("message", (event) => {
        const message = JSON.parse(event.data.toString());
        if (message.id !== 1) return;
        clearTimeout(timer);
        if (message.result?.exceptionDetails) {
          const { exception, text } = message.result.exceptionDetails;
          reject(new Error(exception?.description || text));
        } else {
          resolve(message.result.result.value);
        }
      });
      socket.send(JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: { expression, awaitPromise: true, returnByValue: true },
      }));
    });
  } finally {
    socket.close();
  }
}

async function main() {
  const target = await waitForTarget();
  const deadline = Date.now() + 10_000;
  const ready = 'document.documentElement?.dataset.jiduReady === "true" && Boolean(lastState)';
  while (Date.now() < deadline) {
    if (await evaluate(target, ready)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(await evaluate(target, ready), true);

  const snapshot = await evaluate(
    target,
    `(() => {
      const select = document.querySelector("#language-select");
      select.value = "zh";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return {
        title: document.title,
        brand: document.querySelector("h1").textContent,
        dropTitle: document.querySelector("#drop-title").textContent,
        dropCopy: document.querySelector("#drop-copy").textContent,
        fileButton: document.querySelector("#file-button").textContent,
        fileDisabled: document.querySelector("#file-input").disabled,
        forbidden: ["account-status-chip", "auth-card", "paywall", "trial-label", "purchase-button"]
          .filter((id) => document.getElementById(id)),
        stateKeys: Object.keys(lastState || {}).sort()
      };
    })()`,
  );
  assert.deepEqual(snapshot, {
    title: "即读",
    brand: "即读",
    dropTitle: "把电子书拖到这里",
    dropCopy: (await findEbookConvert())
      ? "支持 EPUB、MOBI、AZW3 和 PDF"
      : "支持 MOBI、AZW3 和 PDF。导入 EPUB 需安装 Calibre。",
    fileButton: "或选择一本书",
    fileDisabled: false,
    forbidden: [],
    stateKeys: ["activity", "busy", "device", "distribution", "ejecting", "pendingBook"],
  });

  const languages = await evaluate(
    target,
    `(() => {
      const select = document.querySelector("#language-select");
      const result = {};
      for (const locale of ["ja", "en"]) {
        select.value = locale;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        result[locale] = {
          title: document.title,
          brand: document.querySelector("h1").textContent,
          dropTitle: document.querySelector("#drop-title").textContent,
          stored: localStorage.getItem("jidu-language")
        };
      }
      return result;
    })()`,
  );
  assert.deepEqual(languages, {
    ja: {
      title: "ReadHop",
      brand: "ReadHop",
      dropTitle: "電子書籍をここにドロップ",
      stored: "ja",
    },
    en: {
      title: "ReadHop",
      brand: "ReadHop",
      dropTitle: "Drop your ebook here",
      stored: "en",
    },
  });

  const formatErrors = await evaluate(
    target,
    `(() => {
      const original = lastState;
      const locale = currentLocale;
      const results = [];
      for (const lang of ["zh", "ja", "en"]) {
        setLocale(lang, { persist: false, notify: false });
        for (const channel of ["direct", "mac-app-store"]) {
          render({
            ...original,
            pendingBook: "Waiting.mobi",
            activity: { phase: "error", code: "UNSUPPORTED_FORMAT", messageKey: "error.UNSUPPORTED_FORMAT" },
            distribution: { channel, supportedExtensions: ["mobi", "azw3", "pdf"] }
          });
          results.push({ channel, message: activityMessage.textContent, accept: fileInput.accept, waiting: dropCopy.textContent });
        }
      }
      setLocale(locale, { persist: false, notify: false });
      render(original);
      return results;
    })()`,
  );
  assert.equal(formatErrors.length, 6);
  for (const { channel, message, accept, waiting } of formatErrors) {
    assert.equal(accept, ".mobi,.azw3,.pdf");
    assert.match(waiting, /Waiting\.mobi/);
    assert.match(message, /MOBI.*AZW3.*PDF/);
    if (channel === "direct") assert.match(message, /Calibre/);
    else assert.doesNotMatch(message, /Calibre|EPUB/);
  }

  const ejected = await evaluate(
    target,
    `(() => {
      const select = document.querySelector("#language-select");
      select.value = "zh";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      render({
        device: null,
        pendingBook: null,
        busy: false,
        ejecting: false,
        activity: { phase: "ejected", titleKey: "activity.ejected", messageKey: "message.ejected" },
        distribution: { channel: "direct", supportedExtensions: ["epub", "mobi", "azw3", "pdf"] },
      });
      return {
        title: document.querySelector("#activity-title").textContent,
        message: document.querySelector("#activity-message").textContent,
        error: document.querySelector("#activity-card").classList.contains("error")
      };
    })()`,
  );
  assert.deepEqual(ejected, {
    title: "已安全弹出",
    message: "现在可以拔下 Kindle 数据线",
    error: false,
  });

  process.stdout.write("Renderer local-only Chinese/Japanese/English verification passed.\n");
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
