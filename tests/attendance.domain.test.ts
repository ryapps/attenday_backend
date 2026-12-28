import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError } from "../src/lib/http-error.js";
import {
  evaluateAttendanceState,
  evaluateAutomaticAttendanceStatus,
  getCheckInStatus,
  haversineDistanceMeters,
  validateCoordinates,
  validateGeofence,
  validateGpsAccuracy,
} from "../src/modules/attendance/attendance.domain.js";
import {
  MAX_ATTENDANCE_EVIDENCE_SIZE,
  validateAttendanceSelfie,
} from "../src/modules/attendance/attendance.evidence.js";

const start = new Date("2026-12-01T08:00:00.000Z");
const end = new Date("2026-12-01T16:00:00.000Z");

function expectCode(action: () => unknown, code: string) {
  assert.throws(
    action,
    (error: unknown) =>
      error instanceof HttpError && error.statusCode === 422 && error.code === code,
  );
}

test("check-in window and attendance status boundaries are inclusive as specified", () => {
  assert.equal(evaluateAttendanceState(null, null, null, start), "NOT_SCHEDULED");
  assert.equal(
    evaluateAttendanceState(
      start,
      end,
      null,
      new Date(start.getTime() - 30 * 60_000 - 1),
    ),
    "BEFORE_CHECK_IN_WINDOW",
  );
  assert.equal(
    getCheckInStatus(start, new Date(start.getTime() - 30 * 60_000)),
    "PRESENT",
  );
  assert.throws(() =>
    getCheckInStatus(start, new Date(start.getTime() - 30 * 60_000 - 1)),
  );
  assert.equal(
    getCheckInStatus(start, new Date(start.getTime() + 5 * 60_000)),
    "PRESENT",
  );
  assert.equal(
    getCheckInStatus(start, new Date(start.getTime() + 5 * 60_000 + 1)),
    "LATE",
  );
  assert.equal(
    getCheckInStatus(start, new Date(start.getTime() + 60 * 60_000)),
    "LATE",
  );
  assert.throws(() =>
    getCheckInStatus(start, new Date(start.getTime() + 60 * 60_000 + 1)),
  );
});

test("check-out and automatic statuses respect the exact shift-end boundary", () => {
  const checkedIn = {
    checkInAt: new Date(start.getTime()),
    checkOutAt: null,
  };
  assert.equal(
    evaluateAttendanceState(
      start,
      end,
      checkedIn,
      new Date(end.getTime() - 1),
    ),
    "WAITING_FOR_CHECK_OUT",
  );
  assert.equal(
    evaluateAttendanceState(start, end, checkedIn, end),
    "CHECK_OUT_AVAILABLE",
  );
  assert.equal(
    evaluateAttendanceState(
      start,
      end,
      checkedIn,
      new Date(end.getTime() + 1),
    ),
    "INCOMPLETE",
  );
  assert.equal(
    evaluateAutomaticAttendanceStatus(start, end, null, end),
    null,
  );
  assert.equal(
    evaluateAutomaticAttendanceStatus(
      start,
      end,
      null,
      new Date(end.getTime() + 1),
    ),
    "ABSENT",
  );
  assert.equal(
    evaluateAutomaticAttendanceStatus(
      start,
      end,
      checkedIn,
      new Date(end.getTime() + 1),
    ),
    "INCOMPLETE",
  );
});

test("overnight action rules use instants across the UTC date boundary", () => {
  const overnightStart = new Date("2026-12-01T20:00:00.000Z");
  const overnightEnd = new Date("2026-12-02T04:00:00.000Z");
  const checkedIn = {
    checkInAt: new Date("2026-12-01T20:00:00.000Z"),
    checkOutAt: null,
  };
  assert.equal(
    evaluateAttendanceState(
      overnightStart,
      overnightEnd,
      checkedIn,
      new Date("2026-12-02T03:59:59.999Z"),
    ),
    "WAITING_FOR_CHECK_OUT",
  );
  assert.equal(
    evaluateAttendanceState(
      overnightStart,
      overnightEnd,
      checkedIn,
      overnightEnd,
    ),
    "CHECK_OUT_AVAILABLE",
  );
});

test("GPS validation accepts the exact limits and rejects invalid or distant values", () => {
  validateGpsAccuracy(50);
  expectCode(() => validateGpsAccuracy(50.01), "LOCATION_ACCURACY_TOO_LOW");
  expectCode(() => validateGpsAccuracy(0), "INVALID_ACCURACY");
  expectCode(() => validateCoordinates(91, 0), "INVALID_COORDINATES");
  expectCode(() => validateCoordinates(0, Number.NaN), "INVALID_COORDINATES");

  const longitudeAt50Meters = (50 / 6_371_000) * (180 / Math.PI);
  assert.ok(
    Math.abs(
      haversineDistanceMeters(0, 0, 0, longitudeAt50Meters) - 50,
    ) < 1e-6,
  );
  validateGeofence(0, longitudeAt50Meters, 0, 0);
  expectCode(
    () => validateGeofence(0, 0.00046, 0, 0),
    "OUTSIDE_GEOFENCE",
  );
  expectCode(
    () => validateGeofence(0, 0, null, null),
    "WORKSITE_LOCATION_NOT_CONFIGURED",
  );
});

test("selfie validation uses file signatures and enforces the existing 5 MB limit", async () => {
  const jpeg = Buffer.from("ffd8ffe000104a4649460001", "hex");
  const png = Buffer.from(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000",
    "hex",
  );
  const webp = Buffer.from(
    "5249464612000000574542505650382000000000",
    "hex",
  );

  assert.equal(await validateAttendanceSelfie(jpeg), "image/jpeg");
  assert.equal(await validateAttendanceSelfie(png), "image/png");
  assert.equal(await validateAttendanceSelfie(webp), "image/webp");
  await assert.rejects(validateAttendanceSelfie(Buffer.alloc(0)));
  await assert.rejects(validateAttendanceSelfie(Buffer.from("not an image")));
  await assert.rejects(
    validateAttendanceSelfie(Buffer.alloc(MAX_ATTENDANCE_EVIDENCE_SIZE + 1)),
  );
});
