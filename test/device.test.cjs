const assert = require("node:assert/strict");
const test = require("node:test");
const {
  ejectVolume,
  waitForVolumeToDisappear,
} = require("../src/device.cjs");

test("waitForVolumeToDisappear observes a delayed unmount", async () => {
  const states = [true, true, false];
  const result = await waitForVolumeToDisappear("/Volumes/Kindle", {
    attempts: 3,
    intervalMs: 0,
    volumeExists: async () => states.shift(),
  });
  assert.equal(result, true);
});

test("ejectVolume succeeds after diskutil and confirms the volume disappeared", async () => {
  const calls = [];
  const result = await ejectVolume("/Volumes/Kindle", {
    attempts: 1,
    intervalMs: 0,
    execFileAsync: async (executable, args) => {
      calls.push({ executable, args });
    },
    volumeExists: async () => false,
  });

  assert.deepEqual(calls, [
    {
      executable: "/usr/sbin/diskutil",
      args: ["eject", "/Volumes/Kindle"],
    },
  ]);
  assert.equal(result.recoveredFromCommandError, false);
});

test("a diskutil error is still success when the volume is already gone", async () => {
  const result = await ejectVolume("/Volumes/Kindle", {
    attempts: 1,
    intervalMs: 0,
    execFileAsync: async () => {
      throw new Error("Unable to find disk");
    },
    volumeExists: async () => false,
  });
  assert.equal(result.recoveredFromCommandError, true);
});

test("the Mac App Store build uses its bundled eject helper", async () => {
  const calls = [];
  const helperPath = "/Applications/ReadHop.app/Contents/Resources/readhop-eject";
  const result = await ejectVolume("/Volumes/Kindle", {
    helperPath,
    attempts: 1,
    intervalMs: 0,
    execFileAsync: async (executable, args) => {
      calls.push({ executable, args });
    },
    volumeExists: async () => false,
  });

  assert.deepEqual(calls, [
    { executable: helperPath, args: ["/Volumes/Kindle"] },
  ]);
  assert.equal(result.recoveredFromCommandError, false);
});

test("ejectVolume fails only when the command fails and the volume remains", async () => {
  await assert.rejects(
    ejectVolume("/Volumes/Kindle", {
      attempts: 2,
      intervalMs: 0,
      execFileAsync: async () => {
        throw new Error("busy");
      },
      volumeExists: async () => true,
    }),
    /busy/,
  );
});
