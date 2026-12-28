import assert from "node:assert/strict";
import test from "node:test";
import { buildInterval, ScheduleTimeError } from "../src/modules/schedule/schedule.time.js";

test("Jakarta regular and overnight shifts convert from business-local time", () => {
  assert.deepEqual(
    buildInterval("2026-12-01", "08:00", "16:00", "Asia/Jakarta"),
    {
      startsAt: new Date("2026-12-01T01:00:00.000Z"),
      endsAt: new Date("2026-12-01T09:00:00.000Z"),
    },
  );
  assert.deepEqual(
    buildInterval("2026-12-01", "20:00", "04:00", "Asia/Jakarta"),
    {
      startsAt: new Date("2026-12-01T13:00:00.000Z"),
      endsAt: new Date("2026-12-01T21:00:00.000Z"),
    },
  );
  assert.deepEqual(
    buildInterval("2026-12-01", "23:00", "07:00", "Asia/Jakarta"),
    {
      startsAt: new Date("2026-12-01T16:00:00.000Z"),
      endsAt: new Date("2026-12-02T00:00:00.000Z"),
    },
  );
});

test("Indonesia and Tokyo zones retain their IANA offsets and business date", () => {
  assert.equal(
    buildInterval("2026-12-01", "08:00", "16:00", "Asia/Makassar")
      .startsAt.toISOString(),
    "2026-12-01T00:00:00.000Z",
  );
  assert.equal(
    buildInterval("2026-12-01", "08:00", "16:00", "Asia/Jayapura")
      .startsAt.toISOString(),
    "2026-11-30T23:00:00.000Z",
  );
  assert.equal(
    buildInterval("2026-12-01", "08:00", "16:00", "Asia/Tokyo")
      .startsAt.toISOString(),
    "2026-11-30T23:00:00.000Z",
  );
  assert.equal(
    buildInterval("2026-12-01", "00:00", "08:00", "Asia/Jakarta")
      .startsAt.toISOString(),
    "2026-11-30T17:00:00.000Z",
  );
});

test("DST gaps and overlaps are rejected instead of guessed", () => {
  assert.throws(
    () => buildInterval("2026-03-08", "02:30", "04:00", "America/New_York"),
    (error) =>
      error instanceof ScheduleTimeError &&
      error.reason === "INVALID_LOCAL_TIME",
  );
  assert.throws(
    () => buildInterval("2026-11-01", "01:30", "03:00", "America/New_York"),
    (error) =>
      error instanceof ScheduleTimeError &&
      error.reason === "INVALID_LOCAL_TIME",
  );
});

test("invalid inputs and equal start/end are rejected", () => {
  for (const [date, start, end, timezone] of [
    ["2026-02-30", "08:00", "16:00", "Asia/Jakarta"],
    ["2026-12-01", "24:00", "16:00", "Asia/Jakarta"],
    ["2026-12-01", "08:00", "08:00", "Asia/Jakarta"],
    ["2026-12-01", "08:00", "16:00", "Not/A_Timezone"],
  ]) {
    assert.throws(() => buildInterval(date, start, end, timezone));
  }
  assert.throws(
    () => buildInterval("2026-12-01", "08:00", "16:00", "Not/A_Timezone"),
    (error) =>
      error instanceof ScheduleTimeError &&
      error.reason === "INVALID_TIMEZONE",
  );
});

test("conversion is independent of the host timezone", () => {
  const originalTimezone = process.env.TZ;
  try {
    process.env.TZ = "Pacific/Honolulu";
    const first = buildInterval(
      "2026-12-01",
      "08:00",
      "16:00",
      "Asia/Jakarta",
    );
    process.env.TZ = "Europe/London";
    const second = buildInterval(
      "2026-12-01",
      "08:00",
      "16:00",
      "Asia/Jakarta",
    );
    assert.deepEqual(first, second);
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
});
