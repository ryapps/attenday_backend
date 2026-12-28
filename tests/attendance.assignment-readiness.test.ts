import assert from "node:assert/strict";
import test from "node:test";
import {
  assertAssignmentTimeVerified,
  isAssignmentTimeVerified,
  type AssignmentTimeSnapshot,
} from "../src/modules/attendance/attendance.assignment-readiness.js";
import { HttpError } from "../src/lib/http-error.js";
import { buildInterval } from "../src/modules/schedule/schedule.time.js";

function snapshot(
  workDate: string,
  startTime: string,
  endTime: string,
  timezone: string,
): AssignmentTimeSnapshot {
  return {
    workDate: new Date(`${workDate}T00:00:00.000Z`),
    startTime,
    endTime,
    timezone,
    ...buildInterval(workDate, startTime, endTime, timezone),
  };
}

test("complete assignment snapshots are eligible", () => {
  const assignment = snapshot(
    "2026-12-01",
    "08:00",
    "16:00",
    "Asia/Jakarta",
  );
  assert.equal(isAssignmentTimeVerified(assignment), true);
  assert.doesNotThrow(() => assertAssignmentTimeVerified(assignment));
});

test("legacy assignments without snapshots fail closed with the public code", () => {
  const legacy = {
    ...snapshot("2026-12-01", "08:00", "16:00", "Asia/Jakarta"),
    timezone: null,
    startTime: null,
    endTime: null,
  };
  assert.equal(isAssignmentTimeVerified(legacy), false);
  assert.throws(
    () => assertAssignmentTimeVerified(legacy),
    (error: unknown) =>
      error instanceof HttpError &&
      error.statusCode === 503 &&
      error.code === "ASSIGNMENT_TIMEZONE_NOT_VERIFIED",
  );
});

test("invalid timezone and inconsistent UTC snapshots are ineligible", () => {
  assert.equal(
    isAssignmentTimeVerified({
      ...snapshot("2026-12-01", "08:00", "16:00", "Asia/Jakarta"),
      timezone: "Not/A_Timezone",
    }),
    false,
  );
  assert.equal(
    isAssignmentTimeVerified({
      ...snapshot("2026-12-01", "08:00", "16:00", "Asia/Jakarta"),
      startsAt: new Date("2026-12-01T08:00:00.000Z"),
    }),
    false,
  );
  assert.equal(
    isAssignmentTimeVerified({
      ...snapshot("2026-12-01", "08:00", "16:00", "Asia/Jakarta"),
      endsAt: new Date("2026-12-01T00:00:00.000Z"),
    }),
    false,
  );
});

test("overnight snapshots are checked using the next local calendar date", () => {
  const overnight = snapshot(
    "2026-12-01",
    "20:00",
    "04:00",
    "Asia/Jakarta",
  );
  assert.equal(overnight.startsAt.toISOString(), "2026-12-01T13:00:00.000Z");
  assert.equal(overnight.endsAt.toISOString(), "2026-12-01T21:00:00.000Z");
  assert.equal(isAssignmentTimeVerified(overnight), true);
  assert.equal(
    isAssignmentTimeVerified({
      ...overnight,
      endsAt: new Date("2026-12-02T21:00:00.000Z"),
    }),
    false,
  );
});
