import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError } from "../src/lib/http-error.js";
import {
  assertAttendanceEvidenceReady,
  isAttendanceEvidenceReady,
} from "../src/modules/attendance/attendance.readiness.js";

test("evidence storage readiness remains an independent write gate", () => {
  const ready = isAttendanceEvidenceReady();
  if (ready) {
    assert.doesNotThrow(assertAttendanceEvidenceReady);
    return;
  }
  assert.throws(
    assertAttendanceEvidenceReady,
    (error: unknown) =>
      error instanceof HttpError &&
      error.statusCode === 503 &&
      error.code === "ATTENDANCE_UNAVAILABLE" &&
      !error.message.includes("R2"),
  );
});
