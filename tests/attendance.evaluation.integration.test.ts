import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, test } from "node:test";
import { Pool } from "pg";
import prisma from "../src/lib/prisma.js";
import { buildInterval } from "../src/modules/schedule/schedule.time.js";
import {
  completeCheckOut,
  createCheckIn,
} from "../src/modules/attendance/attendance.repository.js";
import { runAttendanceEvaluation } from "../src/modules/attendance/attendance.evaluation.service.js";
import {
  attendanceTestAssignmentMarker,
  resetAttendanceTestRecords,
} from "../src/modules/attendance/attendance-test-data.js";
import {
  closeAttendanceWorkerPool,
  runAttendanceEvaluationJob,
} from "../src/modules/attendance/attendance.worker.js";

const advisoryLockPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
});

const organizationId = randomUUID();
const employeeId = randomUUID();
const userId = randomUUID();
const shiftId = randomUUID();

before(async () => {
  await prisma.$connect();
  await prisma.user.create({
    data: {
      id: userId,
      name: "Attendance Evaluation Test",
      email: `${userId}@example.test`,
      passwordHash: "not-used",
    },
  });
  await prisma.organization.create({
    data: {
      id: organizationId,
      name: "ATTENDAY_ATTENDANCE_TEST_ORGANIZATION",
      timezone: "Asia/Jakarta",
    },
  });
  await prisma.organizationMembership.create({
    data: { organizationId, userId, role: "EMPLOYEE" },
  });
  await prisma.employee.create({
    data: {
      id: employeeId,
      organizationId,
      userId,
      employeeCode: "ATTENDAY_ATTENDANCE_TEST_EMPLOYEE",
      fullName: "Attendance Evaluation Employee",
    },
  });
  await prisma.shift.create({
    data: {
      id: shiftId,
      organizationId,
      name: "Evaluation Shift",
      startTime: "08:00",
      endTime: "16:00",
    },
  });
});

after(async () => {
  await prisma.attendance.deleteMany({ where: { organizationId } });
  await prisma.shiftAssignment.deleteMany({ where: { organizationId } });
  await prisma.shift.deleteMany({ where: { id: shiftId } });
  await prisma.employee.deleteMany({ where: { id: employeeId } });
  await prisma.organizationMembership.deleteMany({ where: { organizationId } });
  await prisma.organization.deleteMany({ where: { id: organizationId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
  await closeAttendanceWorkerPool();
  await advisoryLockPool.end();
});

afterEach(async () => {
  await prisma.attendance.deleteMany({ where: { organizationId } });
  await prisma.shiftAssignment.deleteMany({ where: { organizationId } });
});

async function createAssignment(options: {
  date: string;
  startTime: string;
  endTime: string;
  timezone?: string;
  status?: "DRAFT" | "PUBLISHED" | "CANCELLED";
  id?: string;
}) {
  const timezone = options.timezone ?? "Asia/Jakarta";
  const interval = buildInterval(
    options.date,
    options.startTime,
    options.endTime,
    timezone,
  );
  return prisma.shiftAssignment.create({
    data: {
      ...(options.id ? { id: options.id } : {}),
      organizationId,
      employeeId,
      shiftId,
      workDate: new Date(`${options.date}T00:00:00.000Z`),
      startTime: options.startTime,
      endTime: options.endTime,
      timezone,
      startsAt: interval.startsAt,
      endsAt: interval.endsAt,
      status: options.status ?? "PUBLISHED",
    },
  });
}

test("creates ABSENT without evidence, using the assignment timezone snapshot, and is idempotent", async () => {
  const assignment = await createAssignment({
    date: "2026-10-10",
    startTime: "08:00",
    endTime: "16:00",
  });
  await prisma.organization.update({
    where: { id: organizationId },
    data: { timezone: "Asia/Tokyo" },
  });
  await prisma.shift.update({
    where: { id: shiftId },
    data: { startTime: "09:00", endTime: "17:00" },
  });
  const now = new Date("2026-10-10T11:00:00.000Z");

  const first = await runAttendanceEvaluation(now);
  assert.equal(first.absentCreated, 1);
  const attendance = await prisma.attendance.findUnique({
    where: { assignmentId: assignment.id },
  });
  assert.equal(attendance?.status, "ABSENT");
  assert.equal(attendance?.checkInAt, null);
  assert.equal(attendance?.checkOutAt, null);
  assert.equal(attendance?.checkInPhotoKey, null);
  assert.equal(attendance?.checkInLat, null);

  const second = await runAttendanceEvaluation(now);
  assert.equal(second.absentCreated, 0);
  assert.equal(
    await prisma.attendance.count({ where: { assignmentId: assignment.id } }),
    1,
  );
});

test("does not mark ABSENT before its deadline or before a shift ends", async () => {
  const deadlineAssignment = await createAssignment({
    date: "2026-10-11",
    startTime: "10:00",
    endTime: "10:30",
    timezone: "UTC",
  });
  const upcomingAssignment = await createAssignment({
    date: "2026-10-11",
    startTime: "12:00",
    endTime: "13:00",
    timezone: "UTC",
  });
  const now = new Date("2026-10-11T10:45:00.000Z");

  const summary = await runAttendanceEvaluation(now);
  assert.equal(summary.absentCreated, 0);
  assert.equal(
    await prisma.attendance.count({
      where: { assignmentId: { in: [deadlineAssignment.id, upcomingAssignment.id] } },
    }),
    0,
  );
});

test("ignores DRAFT and CANCELLED assignments", async () => {
  const draft = await createAssignment({
    date: "2026-10-12",
    startTime: "08:00",
    endTime: "16:00",
    status: "DRAFT",
  });
  const cancelled = await createAssignment({
    date: "2026-10-13",
    startTime: "08:00",
    endTime: "16:00",
    status: "CANCELLED",
  });

  const summary = await runAttendanceEvaluation(
    new Date("2026-10-13T11:00:00.000Z"),
  );
  assert.equal(summary.absentCreated, 0);
  assert.equal(
    await prisma.attendance.count({
      where: { assignmentId: { in: [draft.id, cancelled.id] } },
    }),
    0,
  );
});

test("skips missing or invalid timezone snapshots and continues later batches", async () => {
  const invalid = await createAssignment({
    id: `a-${randomUUID()}`,
    date: "2026-10-14",
    startTime: "08:00",
    endTime: "16:00",
    timezone: "Asia/Jakarta",
  });
  await prisma.shiftAssignment.update({
    where: { id: invalid.id },
    data: { timezone: "Not/A_Zone" },
  });
  const legacy = await createAssignment({
    id: `b-${randomUUID()}`,
    date: "2026-10-14",
    startTime: "09:00",
    endTime: "17:00",
    timezone: "Asia/Jakarta",
  });
  await prisma.shiftAssignment.update({
    where: { id: legacy.id },
    data: { startTime: null, endTime: null, timezone: null },
  });
  const valid = await createAssignment({
    id: `z-${randomUUID()}`,
    date: "2026-10-14",
    startTime: "08:00",
    endTime: "16:00",
    timezone: "Asia/Makassar",
  });

  const summary = await runAttendanceEvaluation(
    new Date("2026-10-14T11:00:00.000Z"),
    { batchSize: 1 },
  );
  assert.equal(summary.skipped, 2);
  assert.equal(summary.absentCreated, 1);
  assert.equal(
    await prisma.attendance.count({ where: { assignmentId: invalid.id } }),
    0,
  );
  assert.equal(
    await prisma.attendance.count({ where: { assignmentId: legacy.id } }),
    0,
  );
  assert.equal(
    (await prisma.attendance.findUnique({
      where: { assignmentId: valid.id },
    }))?.status,
    "ABSENT",
  );
});

test("updates a checked-in attendance to INCOMPLETE without replacing evidence", async () => {
  const assignment = await createAssignment({
    date: "2026-10-15",
    startTime: "08:00",
    endTime: "16:00",
  });
  const checkInAt = new Date(assignment.startsAt.getTime() + 10 * 60_000);
  const attendance = await prisma.attendance.create({
    data: {
      organizationId,
      employeeId,
      assignmentId: assignment.id,
      workDate: assignment.workDate,
      scheduledStartsAt: assignment.startsAt,
      scheduledEndsAt: assignment.endsAt,
      checkInAt,
      checkInLat: -6.2,
      checkInLng: 106.8,
      checkInAccuracyM: 10,
      checkInPhotoKey: "synthetic-check-in-evidence",
      status: "LATE",
    },
  });

  const exactEnd = await runAttendanceEvaluation(assignment.endsAt);
  assert.equal(exactEnd.incompleteUpdated, 0);
  const afterEnd = await runAttendanceEvaluation(
    new Date(assignment.endsAt.getTime() + 1),
  );
  assert.equal(afterEnd.incompleteUpdated, 1);

  const updated = await prisma.attendance.findUniqueOrThrow({
    where: { id: attendance.id },
  });
  assert.equal(updated.status, "INCOMPLETE");
  assert.equal(updated.checkInAt?.getTime(), checkInAt.getTime());
  assert.equal(updated.checkInPhotoKey, "synthetic-check-in-evidence");
  assert.equal(updated.checkOutAt, null);
  assert.equal(updated.checkOutPhotoKey, null);

  const repeated = await runAttendanceEvaluation(
    new Date(assignment.endsAt.getTime() + 60_000),
  );
  assert.equal(repeated.incompleteUpdated, 0);
});

test("preserves completed attendance and can record checkout after INCOMPLETE", async () => {
  const assignment = await createAssignment({
    date: "2026-10-16",
    startTime: "08:00",
    endTime: "16:00",
  });
  const completed = await prisma.attendance.create({
    data: {
      organizationId,
      employeeId,
      assignmentId: assignment.id,
      workDate: assignment.workDate,
      scheduledStartsAt: assignment.startsAt,
      scheduledEndsAt: assignment.endsAt,
      checkInAt: new Date(assignment.startsAt.getTime() + 5 * 60_000),
      checkOutAt: new Date(assignment.endsAt.getTime() + 60_000),
      status: "PRESENT",
    },
  });
  await runAttendanceEvaluation(
    new Date(assignment.endsAt.getTime() + 2 * 60_000),
  );
  assert.equal(
    (await prisma.attendance.findUniqueOrThrow({ where: { id: completed.id } }))
      .status,
    "PRESENT",
  );

  const incompleteAssignment = await createAssignment({
    date: "2026-10-17",
    startTime: "08:00",
    endTime: "16:00",
  });
  const checkInAt = new Date(
    incompleteAssignment.startsAt.getTime() + 5 * 60_000,
  );
  const incomplete = await prisma.attendance.create({
    data: {
      organizationId,
      employeeId,
      assignmentId: incompleteAssignment.id,
      workDate: incompleteAssignment.workDate,
      scheduledStartsAt: incompleteAssignment.startsAt,
      scheduledEndsAt: incompleteAssignment.endsAt,
      checkInAt,
      status: "PRESENT",
    },
  });
  const checkOutAt = new Date(incompleteAssignment.endsAt.getTime());
  const expected = {
    checkOutAt,
    checkOutLat: -6.2,
    checkOutLng: 106.8,
    checkOutAccuracyM: 10,
    checkOutPhotoKey: "synthetic-check-out-evidence",
    expectedWorkDate: incompleteAssignment.workDate,
    expectedStartsAt: incompleteAssignment.startsAt,
    expectedEndsAt: incompleteAssignment.endsAt,
    expectedStartTime: incompleteAssignment.startTime!,
    expectedEndTime: incompleteAssignment.endTime!,
    expectedTimezone: incompleteAssignment.timezone!,
  };

  await runAttendanceEvaluation(
    new Date(incompleteAssignment.endsAt.getTime() + 1),
  );
  const result = await completeCheckOut(
    incomplete.id,
    organizationId,
    employeeId,
    userId,
    expected,
  );
  assert.ok("attendance" in result);
  const persisted = await prisma.attendance.findUniqueOrThrow({
    where: { id: incomplete.id },
  });
  assert.equal(persisted.checkOutAt?.getTime(), checkOutAt.getTime());
  assert.equal(persisted.status, "INCOMPLETE");
  await runAttendanceEvaluation(
    new Date(incompleteAssignment.endsAt.getTime() + 2 * 60_000),
  );
  assert.equal(
    (await prisma.attendance.findUniqueOrThrow({ where: { id: incomplete.id } }))
      .checkOutAt?.getTime(),
    checkOutAt.getTime(),
  );
});

test("concurrent evaluations create one ABSENT attendance", async () => {
  const assignment = await createAssignment({
    date: "2026-10-18",
    startTime: "08:00",
    endTime: "16:00",
  });
  const now = new Date("2026-10-18T11:00:00.000Z");
  const [first, second] = await Promise.all([
    runAttendanceEvaluation(now),
    runAttendanceEvaluation(now),
  ]);
  assert.equal(first.absentCreated + second.absentCreated, 1);
  assert.equal(
    await prisma.attendance.count({ where: { assignmentId: assignment.id } }),
    1,
  );
});

test("check-in racing with ABSENT evaluation cannot create duplicate records", async () => {
  const assignment = await createAssignment({
    date: "2026-10-19",
    startTime: "08:00",
    endTime: "16:00",
  });
  const now = new Date("2026-10-19T11:00:00.000Z");
  const checkIn = createCheckIn(
    assignment.id,
    organizationId,
    employeeId,
    userId,
    {
      status: "PRESENT",
      checkInAt: new Date(assignment.startsAt.getTime() + 5 * 60_000),
      checkInLat: -6.2,
      checkInLng: 106.8,
      checkInAccuracyM: 10,
      checkInPhotoKey: "synthetic-concurrent-check-in",
      expectedWorkDate: assignment.workDate,
      expectedStartTime: assignment.startTime!,
      expectedEndTime: assignment.endTime!,
      expectedTimezone: assignment.timezone!,
      expectedStartsAt: assignment.startsAt,
      expectedEndsAt: assignment.endsAt,
    },
  );
  await Promise.allSettled([
    runAttendanceEvaluation(now),
    checkIn,
  ]);
  assert.equal(
    await prisma.attendance.count({ where: { assignmentId: assignment.id } }),
    1,
  );
});

test("check-out racing with evaluation preserves the completion and its evidence", async () => {
  const assignment = await createAssignment({
    date: "2026-10-19",
    startTime: "08:00",
    endTime: "16:00",
  });
  const attendance = await prisma.attendance.create({
    data: {
      organizationId,
      employeeId,
      assignmentId: assignment.id,
      workDate: assignment.workDate,
      scheduledStartsAt: assignment.startsAt,
      scheduledEndsAt: assignment.endsAt,
      checkInAt: new Date(assignment.startsAt.getTime() + 5 * 60_000),
      status: "PRESENT",
    },
  });
  const checkOutAt = new Date(assignment.endsAt.getTime() + 60_000);
  const checkout = completeCheckOut(
    attendance.id,
    organizationId,
    employeeId,
    userId,
    {
      checkOutAt,
      checkOutLat: -6.2,
      checkOutLng: 106.8,
      checkOutAccuracyM: 10,
      checkOutPhotoKey: "synthetic-racing-check-out",
      expectedWorkDate: assignment.workDate,
      expectedStartsAt: assignment.startsAt,
      expectedEndsAt: assignment.endsAt,
      expectedStartTime: assignment.startTime!,
      expectedEndTime: assignment.endTime!,
      expectedTimezone: assignment.timezone!,
    },
  );
  await Promise.allSettled([
    runAttendanceEvaluation(checkOutAt),
    checkout,
  ]);
  const persisted = await prisma.attendance.findUniqueOrThrow({
    where: { id: attendance.id },
  });
  assert.ok(persisted.status === "PRESENT" || persisted.status === "INCOMPLETE");
  if (persisted.checkOutAt) {
    assert.equal(persisted.checkOutAt.getTime(), checkOutAt.getTime());
    assert.equal(persisted.checkOutPhotoKey, "synthetic-racing-check-out");
  } else {
    assert.equal(persisted.status, "INCOMPLETE");
  }
  const statusAfterRace = persisted.status;
  await runAttendanceEvaluation(new Date(checkOutAt.getTime() + 60_000));
  const afterRetry = await prisma.attendance.findUniqueOrThrow({
    where: { id: attendance.id },
  });
  assert.equal(afterRetry.status, statusAfterRace);
  assert.equal(afterRetry.checkOutAt?.getTime(), persisted.checkOutAt?.getTime());
});

test("worker handles overnight assignments across Indonesian timezone snapshots", async () => {
  const assignments = await Promise.all([
    createAssignment({
      date: "2026-10-20",
      startTime: "08:00",
      endTime: "16:00",
      timezone: "Asia/Makassar",
    }),
    createAssignment({
      date: "2026-10-21",
      startTime: "08:00",
      endTime: "16:00",
      timezone: "Asia/Jayapura",
    }),
    createAssignment({
      date: "2026-10-22",
      startTime: "20:00",
      endTime: "04:00",
      timezone: "Asia/Jakarta",
    }),
  ]);
  const now = new Date(
    Math.max(...assignments.map((assignment) => assignment.endsAt.getTime())) +
      60 * 60_000,
  );
  const summary = await runAttendanceEvaluation(now);
  assert.equal(summary.absentCreated, 3);
  const records = await prisma.attendance.findMany({
    where: { assignmentId: { in: assignments.map(({ id }) => id) } },
  });
  assert.equal(records.length, 3);
  assert.ok(records.every((record) => record.status === "ABSENT"));
});

test("test data reset removes only tagged attendance and leaves assignments and other records intact", async () => {
  const taggedAssignment = await createAssignment({
    date: "2026-10-23",
    startTime: "08:00",
    endTime: "16:00",
  });
  await prisma.shiftAssignment.update({
    where: { id: taggedAssignment.id },
    data: { notes: attendanceTestAssignmentMarker },
  });
  const regularAssignment = await createAssignment({
    date: "2026-10-24",
    startTime: "08:00",
    endTime: "16:00",
  });
  const taggedAttendance = await prisma.attendance.create({
    data: {
      organizationId,
      employeeId,
      assignmentId: taggedAssignment.id,
      workDate: taggedAssignment.workDate,
      scheduledStartsAt: taggedAssignment.startsAt,
      scheduledEndsAt: taggedAssignment.endsAt,
      status: "ABSENT",
    },
  });
  const regularAttendance = await prisma.attendance.create({
    data: {
      organizationId,
      employeeId,
      assignmentId: regularAssignment.id,
      workDate: regularAssignment.workDate,
      scheduledStartsAt: regularAssignment.startsAt,
      scheduledEndsAt: regularAssignment.endsAt,
      status: "ABSENT",
    },
  });

  assert.equal(
    await resetAttendanceTestRecords(organizationId, employeeId),
    1,
  );
  assert.equal(
    await prisma.attendance.findUnique({
      where: { id: taggedAttendance.id },
    }),
    null,
  );
  assert.ok(
    await prisma.attendance.findUnique({
      where: { id: regularAttendance.id },
    }),
  );
  assert.ok(
    await prisma.shiftAssignment.findUnique({
      where: { id: taggedAssignment.id },
    }),
  );
});

test("scheduled job uses a PostgreSQL advisory lock across instances", async () => {
  const client = await advisoryLockPool.connect();
  let lockHeld = false;
  try {
    await client.query("SELECT pg_advisory_lock($1, $2)", [47_111, 5]);
    lockHeld = true;
    const lockedOut = await runAttendanceEvaluationJob();
    assert.equal(lockedOut.lockAcquired, false);
    await client.query("SELECT pg_advisory_unlock($1, $2)", [47_111, 5]);
    lockHeld = false;
    const acquired = await runAttendanceEvaluationJob();
    assert.equal(acquired.lockAcquired, true);
    assert.equal(acquired.summary.processed, 0);
  } finally {
    if (lockHeld) {
      await client.query("SELECT pg_advisory_unlock($1, $2)", [47_111, 5]);
    }
    client.release();
  }
});
