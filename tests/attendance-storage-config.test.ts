import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveAttendanceEvidenceStorageConfig } from "../src/lib/attendance-evidence-storage.js";
import { HttpError } from "../src/lib/http-error.js";

const dedicatedConfiguration = {
  ATTENDANCE_R2_ENDPOINT: "https://test-account.r2.cloudflarestorage.com",
  ATTENDANCE_R2_BUCKET: "gawen-attendance-test",
  ATTENDANCE_R2_ACCESS_KEY_ID: "attendance-key",
  ATTENDANCE_R2_SECRET_ACCESS_KEY: "attendance-secret",
  R2_BUCKET: "gawen-public",
  R2_ACCESS_KEY_ID: "public-key",
  R2_SECRET_ACCESS_KEY: "public-secret",
};

test("Attendance storage resolves only its dedicated bucket and credentials", () => {
  assert.deepEqual(
    resolveAttendanceEvidenceStorageConfig(dedicatedConfiguration),
    {
      endpoint: "https://test-account.r2.cloudflarestorage.com",
      bucket: "gawen-attendance-test",
      accessKeyId: "attendance-key",
      secretAccessKey: "attendance-secret",
    },
  );
});

test("Attendance storage fails safely when dedicated credentials are missing", () => {
  assert.throws(
    () =>
      resolveAttendanceEvidenceStorageConfig({
        ...dedicatedConfiguration,
        ATTENDANCE_R2_SECRET_ACCESS_KEY: undefined,
      }),
    (error: unknown) =>
      error instanceof HttpError &&
      error.statusCode === 503 &&
      !error.message.includes("attendance-secret"),
  );
});

test("Attendance storage rejects public bucket or credential reuse", () => {
  assert.throws(
    () =>
      resolveAttendanceEvidenceStorageConfig({
        ...dedicatedConfiguration,
        ATTENDANCE_R2_BUCKET: "gawen-public",
      }),
    (error: unknown) => error instanceof HttpError && error.statusCode === 503,
  );
  assert.throws(
    () =>
      resolveAttendanceEvidenceStorageConfig({
        ...dedicatedConfiguration,
        ATTENDANCE_R2_ACCESS_KEY_ID: "public-key",
      }),
    (error: unknown) => error instanceof HttpError && error.statusCode === 503,
  );
  assert.throws(
    () =>
      resolveAttendanceEvidenceStorageConfig({
        ...dedicatedConfiguration,
        ATTENDANCE_R2_SECRET_ACCESS_KEY: "public-secret",
      }),
    (error: unknown) => error instanceof HttpError && error.statusCode === 503,
  );
});
