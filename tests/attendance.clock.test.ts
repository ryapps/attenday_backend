import assert from "node:assert/strict";
import { test } from "node:test";
import { createAttendanceClock } from "../src/lib/attendance-clock.js";

test("production always returns actual time and rejects simulation controls", async () => {
  let actualTime = new Date("2026-12-01T10:00:00.000Z");
  const clock = createAttendanceClock({
    environment: "production",
    enabled: true,
    actualNow: () => actualTime,
  });

  assert.equal((await clock.now()).toISOString(), actualTime.toISOString());
  await assert.rejects(clock.setSimulatedTime(new Date(0)));
  await assert.rejects(clock.advanceSimulatedTime(1_000));
  await assert.rejects(clock.reset());

  actualTime = new Date("2026-12-01T11:00:00.000Z");
  assert.equal((await clock.now()).toISOString(), actualTime.toISOString());
  assert.equal((await clock.status()).simulated, false);
});

test("development can set, advance, and reset its simulated instant", async () => {
  const actualTime = new Date("2026-12-01T10:00:00.000Z");
  const clock = createAttendanceClock({
    environment: "development",
    enabled: true,
    actualNow: () => actualTime,
  });
  const simulatedTime = new Date("2026-12-01T08:00:00.000Z");

  assert.equal(
    (await clock.setSimulatedTime(simulatedTime)).toISOString(),
    simulatedTime.toISOString(),
  );
  simulatedTime.setUTCFullYear(2030);
  assert.equal((await clock.now()).toISOString(), "2026-12-01T08:00:00.000Z");
  assert.equal(
    (await clock.advanceSimulatedTime(90_000)).toISOString(),
    "2026-12-01T08:01:30.000Z",
  );
  assert.deepEqual(await clock.status(), {
    environment: "development",
    simulated: true,
    currentTime: "2026-12-01T08:01:30.000Z",
    simulatedTime: "2026-12-01T08:01:30.000Z",
  });
  assert.equal((await clock.reset()).toISOString(), actualTime.toISOString());
  assert.equal((await clock.status()).simulatedTime, null);
});

test("staging simulation requires its explicit feature flag", async () => {
  const clock = createAttendanceClock({
    environment: "staging",
    enabled: false,
    actualNow: () => new Date("2026-12-01T10:00:00.000Z"),
  });
  await assert.rejects(clock.setSimulatedTime(new Date(0)));
});
