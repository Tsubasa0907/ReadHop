const fsp = require("node:fs/promises");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

async function volumeExists(volumePath) {
  try {
    await fsp.access(volumePath);
    return true;
  } catch {
    return false;
  }
}

async function waitForVolumeToDisappear(volumePath, options = {}) {
  const attempts = options.attempts ?? 20;
  const intervalMs = options.intervalMs ?? 100;
  const exists = options.volumeExists || volumeExists;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (!(await exists(volumePath))) return true;
    if (intervalMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
  return false;
}

async function ejectVolume(volumePath, options = {}) {
  const run = options.execFileAsync || execFileAsync;
  const executable = options.helperPath || "/usr/sbin/diskutil";
  const args = options.helperPath ? [volumePath] : ["eject", volumePath];
  let commandError = null;

  try {
    await run(executable, args);
  } catch (error) {
    commandError = error;
  }

  const disappeared = await waitForVolumeToDisappear(volumePath, options);
  if (disappeared) {
    return { recoveredFromCommandError: Boolean(commandError) };
  }
  if (commandError) throw commandError;
  throw new Error("The Kindle volume remained mounted after diskutil eject.");
}

module.exports = {
  ejectVolume,
  waitForVolumeToDisappear,
};
