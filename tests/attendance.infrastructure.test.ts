import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import prisma from "../src/lib/prisma.js";
import {
  createAttendanceEvidenceKey,
  deleteAttendanceEvidence,
  uploadAttendanceEvidence,
} from "../src/lib/object-storage.js";
import {
  completeCheckOut,
  createCheckIn,
} from "../src/modules/attendance/attendance.repository.js";

const organizationId = randomUUID();
const employeeId = randomUUID();
const userId = randomUUID();
const attendanceId = randomUUID();
const shiftId = randomUUID();
const assignmentId = randomUUID();
const concurrencyAssignmentId = randomUUID();

before(async () => {
  await prisma.$connect();
  await prisma.user.create({
    data: {
      id: userId,
      name: "Attendance Infrastructure Test",
      email: `${userId}@example.test`,
      passwordHash: "not-used",
    },
  });
  await prisma.organization.create({
    data: { id: organizationId, name: "Attendance Test Organization" },
  });
  await prisma.organizationMembership.create({
    data: {
      organizationId,
      userId,
      role: "EMPLOYEE",
    },
  });
  await prisma.employee.create({
    data: {
      id: employeeId,
      organizationId,
      userId,
      employeeCode: `ATT-${randomUUID()}`,
      fullName: "Attendance Test Employee",
    },
  });
  await prisma.shift.create({
    data: {
      id: shiftId,
      organizationId,
      name: "Infrastructure Shift",
      startTime: "20:00",
      endTime: "04:00",
    },
  });
  await prisma.shiftAssignment.create({
    data: {
      id: assignmentId,
      organizationId,
      employeeId,
      shiftId,
      workDate: new Date("2026-11-20T00:00:00.000Z"),
      startTime: "20:00",
      endTime: "04:00",
      timezone: "UTC",
      startsAt: new Date("2026-11-20T20:00:00.000Z"),
      endsAt: new Date("2026-11-21T04:00:00.000Z"),
      status: "PUBLISHED",
    },
  });
  await prisma.shiftAssignment.create({
    data: {
      id: concurrencyAssignmentId,
      organizationId,
      employeeId,
      shiftId,
      workDate: new Date("2026-11-22T00:00:00.000Z"),
      startTime: "20:00",
      endTime: "04:00",
      timezone: "UTC",
      startsAt: new Date("2026-11-22T20:00:00.000Z"),
      endsAt: new Date("2026-11-23T04:00:00.000Z"),
      status: "PUBLISHED",
    },
  });
});

after(async () => {
  await prisma.attendance.deleteMany({ where: { organizationId } });
  await prisma.shiftAssignment.deleteMany({ where: { organizationId } });
  await prisma.shift.deleteMany({ where: { organizationId } });
  await prisma.employee.deleteMany({ where: { organizationId } });
  await prisma.organizationMembership.deleteMany({
    where: { organizationId },
  });
  await prisma.organization.deleteMany({ where: { id: organizationId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

test("organization worksite coordinates require paired valid values", async () => {
  await prisma.organization.update({
    where: { id: organizationId },
    data: {
      worksiteLatitude: -6.2000001,
      worksiteLongitude: 106.8166666,
    },
  });

  await assert.rejects(
    prisma.organization.update({
      where: { id: organizationId },
      data: { worksiteLatitude: -6.2, worksiteLongitude: null },
    }),
  );
  await assert.rejects(
    prisma.organization.update({
      where: { id: organizationId },
      data: { worksiteLatitude: 91, worksiteLongitude: 106.8 },
    }),
  );
  await assert.rejects(
    prisma.organization.update({
      where: { id: organizationId },
      data: { worksiteLatitude: -6.2, worksiteLongitude: 181 },
    }),
  );
});

test("attendance snapshots and nullable legacy assignment compatibility", async () => {
  await prisma.attendance.create({
    data: {
      id: attendanceId,
      organizationId,
      employeeId,
      assignmentId,
      workDate: new Date("2026-11-20T00:00:00.000Z"),
      scheduledStartsAt: new Date("2026-11-20T20:00:00.000Z"),
      scheduledEndsAt: new Date("2026-11-21T04:00:00.000Z"),
      checkInAt: new Date("2026-11-20T20:01:00.000Z"),
      checkInLat: -6.2000001,
      checkInLng: 106.8166666,
      checkInAccuracyM: 12.5,
      status: "PRESENT",
    },
  });

  const attendance = await prisma.attendance.findUnique({
    where: { id: attendanceId },
  });
  assert.equal(attendance?.scheduledStartsAt?.toISOString(), "2026-11-20T20:00:00.000Z");
  assert.equal(attendance?.scheduledEndsAt?.toISOString(), "2026-11-21T04:00:00.000Z");

  await assert.rejects(
    prisma.attendance.create({
      data: {
        organizationId,
        employeeId,
        assignmentId,
        status: "PRESENT",
      },
    }),
    (error: unknown) =>
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002",
  );

  await assert.rejects(
    prisma.attendance.create({
      data: {
        organizationId,
        employeeId,
        status: "PRESENT",
        checkInLat: -6.2,
      },
    }),
  );
});

test("concurrent repository check-ins create at most one record per assignment", async () => {
  const expectedWorkDate = new Date("2026-11-22T00:00:00.000Z");
  const expectedStartsAt = new Date("2026-11-22T20:00:00.000Z");
  const expectedEndsAt = new Date("2026-11-23T04:00:00.000Z");
  const results = await Promise.allSettled(
    ["synthetic-check-in-a", "synthetic-check-in-b"].map((key) =>
      createCheckIn(
        concurrencyAssignmentId,
        organizationId,
        employeeId,
        userId,
        {
          status: "PRESENT",
          checkInAt: new Date("2026-11-22T20:01:00.000Z"),
          checkInLat: -6.2,
          checkInLng: 106.8,
          checkInAccuracyM: 10,
          checkInPhotoKey: key,
          expectedWorkDate,
          expectedStartTime: "20:00",
          expectedEndTime: "04:00",
          expectedTimezone: "UTC",
          expectedStartsAt,
          expectedEndsAt,
        },
      ),
    ),
  );
  const successfulCreates = results.filter(
    (result) =>
      result.status === "fulfilled" &&
      "attendance" in result.value,
  );
  assert.equal(successfulCreates.length, 1);
  const persisted = await prisma.attendance.findUnique({
    where: { assignmentId: concurrencyAssignmentId },
  });
  assert.ok(persisted);
});

test("concurrent repository check-outs cannot overwrite the first completion", async () => {
  const results = await Promise.allSettled(
    [
      new Date("2026-11-21T04:01:00.000Z"),
      new Date("2026-11-21T04:02:00.000Z"),
    ].map((checkOutAt, index) =>
      completeCheckOut(
        attendanceId,
        organizationId,
        employeeId,
        userId,
        {
          checkOutAt,
          checkOutLat: -6.2,
          checkOutLng: 106.8,
          checkOutAccuracyM: 10,
          checkOutPhotoKey: `synthetic-check-out-${index}`,
          expectedWorkDate: new Date("2026-11-20T00:00:00.000Z"),
          expectedStartsAt: new Date("2026-11-20T20:00:00.000Z"),
          expectedEndsAt: new Date("2026-11-21T04:00:00.000Z"),
          expectedStartTime: "20:00",
          expectedEndTime: "04:00",
          expectedTimezone: "UTC",
        },
      ),
    ),
  );
  const successfulUpdates = results.filter(
    (result) =>
      result.status === "fulfilled" &&
      "attendance" in result.value,
  );
  assert.equal(successfulUpdates.length, 1);
  const persisted = await prisma.attendance.findUnique({
    where: { id: attendanceId },
  });
  assert.ok(persisted?.checkOutAt);
  assert.ok(persisted.checkOutPhotoKey?.startsWith("synthetic-check-out-"));
});

test("attendance evidence uses private server-generated keys", () => {
  const key = createAttendanceEvidenceKey(
    organizationId,
    employeeId,
    attendanceId,
    "check-in",
    "image/jpeg",
  );
  assert.match(
    key,
    /^attendance-evidence\/[0-9a-f]{64}\/[0-9a-f]{64}\/check-in\/[^/]+\/[0-9a-f-]+\.jpg$/,
  );
  assert.doesNotMatch(key, /^https?:\/\//);
});

test("private evidence helpers reject invalid keys", async () => {
  await assert.rejects(
    uploadAttendanceEvidence(
      "profile-avatars/test.jpg",
      Buffer.from("not-an-image"),
      "image/jpeg",
    ),
  );
  await deleteAttendanceEvidence("https://example.com/private.jpg");
});
