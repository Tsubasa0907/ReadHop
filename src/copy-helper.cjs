const { execFile } = require("node:child_process");

class CopyHelperError extends Error {
  constructor(code, message, cause) {
    super(message, { cause });
    this.name = "CopyHelperError";
    this.code = code;
  }
}

const messages = {
  IMPORT_HELPER_REQUIRED: "导入组件不可用，请重新安装即读。",
  DESTINATION_INVALID: "Kindle 目标目录无效，请重新连接设备。",
  REQUEST_INVALID: "导入请求无效，请重新尝试。",
  SOURCE_CHANGED: "电子书在导入过程中发生了变化，请重新拖入。",
  VERIFY_FAILED: "文件校验没有通过，Kindle 中未保留不完整文件。",
  COPY_FAILED: "无法写入 Kindle。请确认数据线连接稳定，并留有足够空间。",
};

function parseFailure(stderr) {
  try {
    const payload = JSON.parse(String(stderr || "").trim());
    return typeof payload.code === "string" ? payload.code : "COPY_FAILED";
  } catch {
    return "COPY_FAILED";
  }
}

function copyWithHelper(helperPath, request, options = {}) {
  const execute = options.execFile || execFile;
  return new Promise((resolve, reject) => {
    const child = execute(
      helperPath,
      [],
      {
        encoding: "utf8",
        maxBuffer: 128 * 1024,
        timeout: 60_000,
      },
      (error, stdout, stderr) => {
        if (!error) {
          try {
            const payload = JSON.parse(String(stdout || "").trim());
            if (payload.ok === true) return resolve();
          } catch {
            // Invalid helper output is treated as a failed copy.
          }
        }
        const code = ["ENOENT", "EACCES"].includes(error?.code)
          ? "IMPORT_HELPER_REQUIRED"
          : parseFailure(stderr);
        reject(new CopyHelperError(code, messages[code] || messages.COPY_FAILED, error));
      },
    );
    child.stdin.on("error", (error) => {
      reject(new CopyHelperError("COPY_FAILED", messages.COPY_FAILED, error));
    });
    child.stdin.end(JSON.stringify({ version: 2, ...request }));
  });
}

module.exports = { CopyHelperError, copyWithHelper, parseFailure };
