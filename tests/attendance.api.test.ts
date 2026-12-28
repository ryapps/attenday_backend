import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import request from "supertest";
import { Temporal } from "@js-temporal/polyfill";
import app from "../src/app.js";
import prisma from "../src/lib/prisma.js";
import { buildInterval } from "../src/modules/schedule/schedule.time.js";
import { closeAttendanceWorkerPool } from "../src/modules/attendance/attendance.worker.js";
import { attendanceStorageRequests } from "./attendance-storage-mock.js";

const userId = randomUUID();
const otherUserId = randomUUID();
const inactiveUserId = randomUUID();
const organizationId = randomUUID();
const otherOrganizationId = randomUUID();
const employeeId = randomUUID();
const coworkerEmployeeId = randomUUID();
const otherOrganizationEmployeeId = randomUUID();
const employeeSecondOrganizationId = randomUUID();
const inactiveEmployeeId = randomUUID();
const attendanceShiftId = randomUUID();
const eligibleAssignmentId = randomUUID();
const legacyAssignmentId = randomUUID();
const legacyAttendanceId = randomUUID();
const attendanceIds = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
];
const userToken = randomBytes(32).toString("base64url");
const inactiveToken = randomBytes(32).toString("base64url");
const timezone = "Asia/Jakarta";
const fixtureNow = Temporal.Now.zonedDateTimeISO(timezone);
const eligibleStart = fixtureNow
  .subtract({ minutes: 40 })
  .round({ smallestUnit: "minute", roundingMode: "floor" });
const eligibleEnd = fixtureNow
  .subtract({ minutes: 5 })
  .round({ smallestUnit: "minute", roundingMode: "floor" });
const eligibleWorkDate = eligibleStart.toPlainDate().toString();
const eligibleStartTime = eligibleStart
  .toPlainTime()
  .toString({ smallestUnit: "minute" });
const eligibleEndTime = eligibleEnd
  .toPlainTime()
  .toString({ smallestUnit: "minute" });
const eligibleInterval = buildInterval(
  eligibleWorkDate,
  eligibleStartTime,
  eligibleEndTime,
  timezone,
);
const legacyStart = fixtureNow
  .subtract({ minutes: 100 })
  .round({ smallestUnit: "minute", roundingMode: "floor" });
const legacyEnd = fixtureNow
  .subtract({ minutes: 65 })
  .round({ smallestUnit: "minute", roundingMode: "floor" });
const legacyWorkDate = legacyStart.toPlainDate().toString();
const legacyInterval = buildInterval(
  legacyWorkDate,
  legacyStart.toPlainTime().toString({ smallestUnit: "minute" }),
  legacyEnd.toPlainTime().toString({ smallestUnit: "minute" }),
  timezone,
);

before(async () => {
  await prisma.$connect();
  await prisma.user.createMany({
    data: [
      {
        id: userId,
        name: "Attendance API User",
        email: `${userId}@example.test`,
        passwordHash: "not-used",
      },
      {
        id: otherUserId,
        name: "Other Attendance User",
        email: `${otherUserId}@example.test`,
        passwordHash: "not-used",
      },
      {
        id: inactiveUserId,
        name: "Inactive Attendance User",
        email: `${inactiveUserId}@example.test`,
        passwordHash: "not-used",
      },
    ],
  });
  await prisma.organization.createMany({
    data: [
      {
        id: organizationId,
        name: "ATTENDAY_ATTENDANCE_TEST_ORGANIZATION",
        worksiteLatitude: -6.2,
        worksiteLongitude: 106.8,
      },
      { id: otherOrganizationId, name: "Other Attendance Organization" },
    ],
  });
  await prisma.organizationMembership.createMany({
    data: [
      { organizationId, userId, role: "EMPLOYEE" },
      { organizationId: otherOrganizationId, userId, role: "EMPLOYEE" },
      { organizationId, userId: otherUserId, role: "EMPLOYEE" },
      { organizationId: otherOrganizationId, userId: otherUserId, role: "EMPLOYEE" },
      { organizationId, userId: inactiveUserId, role: "EMPLOYEE" },
    ],
  });
  await prisma.employee.createMany({
    data: [
      {
        id: employeeId,
        organizationId,
        userId,
        employeeCode: "ATTENDAY_ATTENDANCE_TEST_EMPLOYEE",
        fullName: "Attendance API User",
      },
      {
        id: coworkerEmployeeId,
        organizationId,
        userId: otherUserId,
        employeeCode: `ATT-${randomUUID()}`,
        fullName: "Other Attendance User",
      },
      {
        id: otherOrganizationEmployeeId,
        organizationId: otherOrganizationId,
        userId: otherUserId,
        employeeCode: `ATT-${randomUUID()}`,
        fullName: "Other Organization User",
      },
      {
        id: employeeSecondOrganizationId,
        organizationId: otherOrganizationId,
        userId,
        employeeCode: `ATT-${randomUUID()}`,
        fullName: "Attendance API User (second organization)",
      },
      {
        id: inactiveEmployeeId,
        organizationId,
        userId: inactiveUserId,
        employeeCode: `ATT-${randomUUID()}`,
        fullName: "Inactive Attendance User",
        status: "INACTIVE",
      },
    ],
  });
  await prisma.shift.create({
    data: {
      id: attendanceShiftId,
      organizationId,
      name: "Attendance readiness shift",
      startTime: eligibleStartTime,
      endTime: eligibleEndTime,
      capacity: 10,
    },
  });
  await prisma.shiftAssignment.createMany({
    data: [
      {
        id: eligibleAssignmentId,
        organizationId,
        employeeId,
        shiftId: attendanceShiftId,
        workDate: new Date(`${eligibleWorkDate}T00:00:00.000Z`),
        startTime: eligibleStartTime,
        endTime: eligibleEndTime,
        timezone,
        startsAt: eligibleInterval.startsAt,
        endsAt: eligibleInterval.endsAt,
        status: "PUBLISHED",
        notes: "ATTENDAY_ATTENDANCE_TEST_FIXTURE",
      },
      {
        id: legacyAssignmentId,
        organizationId,
        employeeId,
        shiftId: attendanceShiftId,
        workDate: new Date(`${legacyWorkDate}T00:00:00.000Z`),
        startsAt: legacyInterval.startsAt,
        endsAt: legacyInterval.endsAt,
        status: "PUBLISHED",
      },
    ],
  });
  await prisma.authSession.createMany({
    data: [
      {
        userId,
        tokenHash: createHash("sha256").update(userToken).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
      {
        userId: inactiveUserId,
        tokenHash: createHash("sha256").update(inactiveToken).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
    ],
  });
  await prisma.attendance.createMany({
    data: [
      {
        id: attendanceIds[0],
        organizationId,
        employeeId,
        workDate: new Date("2026-12-01T00:00:00.000Z"),
        scheduledStartsAt: new Date("2026-12-01T08:00:00.000Z"),
        scheduledEndsAt: new Date("2026-12-01T16:00:00.000Z"),
        checkInAt: new Date("2026-12-01T08:01:00.000Z"),
        checkInLat: -6.2,
        checkInLng: 106.8,
        checkInAccuracyM: 10,
        checkInPhotoKey: "attendance-evidence/private-one.jpg",
        status: "PRESENT",
      },
      {
        id: attendanceIds[1],
        organizationId,
        employeeId,
        workDate: new Date("2026-11-30T00:00:00.000Z"),
        scheduledStartsAt: new Date("2026-11-30T20:00:00.000Z"),
        scheduledEndsAt: new Date("2026-12-01T04:00:00.000Z"),
        checkInAt: new Date("2026-11-30T20:10:00.000Z"),
        status: "LATE",
      },
      {
        id: attendanceIds[2],
        organizationId,
        employeeId: coworkerEmployeeId,
        workDate: new Date("2026-12-01T00:00:00.000Z"),
        status: "PRESENT",
      },
      {
        id: attendanceIds[3],
        organizationId: otherOrganizationId,
        employeeId: otherOrganizationEmployeeId,
        workDate: new Date("2026-12-01T00:00:00.000Z"),
        status: "PRESENT",
      },
      {
        id: attendanceIds[4],
        organizationId: otherOrganizationId,
        employeeId,
        workDate: new Date("2026-12-01T00:00:00.000Z"),
        status: "PRESENT",
      },
    ],
  });
});

after(async () => {
  await prisma.attendance.deleteMany({
    where: { organizationId: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.shiftAssignment.deleteMany({
    where: { organizationId: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.authSession.deleteMany({
    where: { userId: { in: [userId, inactiveUserId] } },
  });
  await prisma.employee.deleteMany({
    where: {
      id: {
        in: [
          employeeId,
          coworkerEmployeeId,
          otherOrganizationEmployeeId,
          employeeSecondOrganizationId,
          inactiveEmployeeId,
        ],
      },
    },
  });
  await prisma.shift.deleteMany({
    where: { organizationId: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.organizationMembership.deleteMany({
    where: {
      userId: { in: [userId, otherUserId, inactiveUserId] },
      organizationId: { in: [organizationId, otherOrganizationId] },
    },
  });
  await prisma.organization.deleteMany({
    where: { id: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: [userId, otherUserId, inactiveUserId] } },
  });
  await closeAttendanceWorkerPool();
  await prisma.$disconnect();
});

function asUser(token = userToken) {
  return `Bearer ${token}`;
}

test("attendance endpoints require authentication and active employee membership", async () => {
  const unauthenticated = await request(app).get("/api/me/attendance");
  assert.equal(unauthenticated.status, 401);

  const inactive = await request(app)
    .get("/api/me/attendance")
    .set("Authorization", asUser(inactiveToken));
  assert.equal(inactive.status, 403);
});

test("history pagination and filters use only the authenticated employee's business dates", async () => {
  const firstPage = await request(app)
    .get("/api/me/attendance?page=1&limit=1&status=PRESENT")
    .set("Authorization", asUser());
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.body.data.attendances.length, 1);
  assert.equal(firstPage.body.data.attendances[0].id, attendanceIds[0]);
  assert.deepEqual(firstPage.body.data.pagination, {
    page: 1,
    limit: 1,
    total: 1,
    totalPages: 1,
  });
  assert.equal(
    Object.hasOwn(firstPage.body.data.attendances[0], "checkInPhotoKey"),
    false,
  );
  assert.equal(
    Object.hasOwn(firstPage.body.data.attendances[0], "checkInLat"),
    false,
  );
  assert.deepEqual(firstPage.body.data.attendances[0].scheduleSnapshot, {
    workDate: "2026-12-01",
    startTime: "08:00",
    endTime: "16:00",
    timezone: null,
    instantsVerified: false,
  });

  const pageTwo = await request(app)
    .get("/api/me/attendance?page=2&limit=1")
    .set("Authorization", asUser());
  assert.equal(pageTwo.status, 200);
  assert.equal(pageTwo.body.data.attendances[0].id, attendanceIds[1]);
  assert.equal(pageTwo.body.data.pagination.total, 2);

  const dateFiltered = await request(app)
    .get(
      "/api/me/attendance?startDate=2026-12-01&endDate=2026-12-01&status=LATE",
    )
    .set("Authorization", asUser());
  assert.equal(dateFiltered.status, 200);
  assert.deepEqual(dateFiltered.body.data.attendances, []);
});

test("attendance detail is owned, organization-scoped, and omits private evidence keys", async () => {
  const own = await request(app)
    .get(`/api/me/attendance/${attendanceIds[0]}`)
    .set("Authorization", asUser());
  assert.equal(own.status, 200);
  assert.equal(own.body.data.attendance.id, attendanceIds[0]);
  assert.equal(
    JSON.stringify(own.body.data).includes("private-one.jpg"),
    false,
  );

  const coworker = await request(app)
    .get(`/api/me/attendance/${attendanceIds[2]}`)
    .set("Authorization", asUser());
  assert.equal(coworker.status, 404);
  const otherOrganization = await request(app)
    .get(`/api/me/attendance/${attendanceIds[3]}`)
    .set("Authorization", asUser());
  assert.equal(otherOrganization.status, 404);
  const mismatchedScope = await request(app)
    .get(`/api/me/attendance/${attendanceIds[4]}`)
    .set("Authorization", asUser());
  assert.equal(mismatchedScope.status, 404);
});

test("status exposes timezone readiness per assignment without a global legacy gate", async () => {
  const status = await request(app)
    .get("/api/me/attendance/status")
    .set("Authorization", asUser());
  assert.equal(status.status, 200);
  assert.equal(status.body.data.state, "CHECK_IN_AVAILABLE");
  assert.deepEqual(status.body.data.availableActions, ["CHECK_IN"]);
  const eligible = status.body.data.assignments.find(
    (item: { assignmentId: string }) =>
      item.assignmentId === eligibleAssignmentId,
  );
  assert.equal(eligible.timeReadiness.eligible, true);
  const legacy = status.body.data.assignments.find(
    (item: { assignmentId: string }) => item.assignmentId === legacyAssignmentId,
  );
  assert.equal(legacy.state, "UNAVAILABLE");
  assert.deepEqual(legacy.availableActions, []);
  assert.equal(legacy.reason, "ASSIGNMENT_TIMEZONE_NOT_VERIFIED");
  assert.equal(
    legacy.timeReadiness.errorCode,
    "ASSIGNMENT_TIMEZONE_NOT_VERIFIED",
  );
});

test("verified snapshots allow check-in/out; legacy assignments fail closed", async () => {
  await prisma.organization.update({
    where: { id: organizationId },
    data: { timezone: "Asia/Makassar" },
  });
  await prisma.shift.update({
    where: { id: attendanceShiftId },
    data: { startTime: "08:00", endTime: "16:00" },
  });
  const unchangedAssignment = await prisma.shiftAssignment.findUniqueOrThrow({
    where: { id: eligibleAssignmentId },
    select: { timezone: true, startTime: true, endTime: true },
  });
  assert.deepEqual(unchangedAssignment, {
    timezone: "Asia/Jakarta",
    startTime: eligibleStartTime,
    endTime: eligibleEndTime,
  });

  const photo = Buffer.from(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000",
    "hex",
  );
  const requestsBeforeLegacy = attendanceStorageRequests.length;
  const legacyCheckIn = await request(app)
    .post("/api/me/attendance/check-in")
    .set("Authorization", asUser())
    .field("assignmentId", legacyAssignmentId)
    .field("latitude", "-6.2")
    .field("longitude", "106.8")
    .field("accuracy", "10")
    .attach("photo", photo, "synthetic.png");
  assert.equal(legacyCheckIn.status, 503);
  assert.equal(
    legacyCheckIn.body.code,
    "ASSIGNMENT_TIMEZONE_NOT_VERIFIED",
  );

  await prisma.attendance.create({
    data: {
      id: legacyAttendanceId,
      organizationId,
      employeeId,
      assignmentId: legacyAssignmentId,
      workDate: new Date(`${legacyWorkDate}T00:00:00.000Z`),
      scheduledStartsAt: legacyInterval.startsAt,
      scheduledEndsAt: legacyInterval.endsAt,
      checkInAt: new Date(legacyInterval.startsAt.getTime() + 60_000),
      checkInPhotoKey: "attendance-evidence/legacy-test-object.jpg",
      status: "LATE",
    },
  });

  const legacyCheckOut = await request(app)
    .post("/api/me/attendance/check-out")
    .set("Authorization", asUser())
    .field("attendanceId", legacyAttendanceId)
    .field("latitude", "-6.2")
    .field("longitude", "106.8")
    .field("accuracy", "10")
    .attach("photo", photo, "synthetic.png");
  assert.equal(legacyCheckOut.status, 503);
  assert.equal(
    legacyCheckOut.body.code,
    "ASSIGNMENT_TIMEZONE_NOT_VERIFIED",
  );
  assert.equal(attendanceStorageRequests.length, requestsBeforeLegacy);
});

test("verified assignment accepts check-in and scheduled check-out", async () => {
  const photo = Buffer.from(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000",
    "hex",
  );
  const checkIn = await request(app)
    .post("/api/me/attendance/check-in")
    .set("Authorization", asUser())
    .field("assignmentId", eligibleAssignmentId)
    .field("latitude", "-6.2")
    .field("longitude", "106.8")
    .field("accuracy", "10")
    .attach("photo", photo, "synthetic.png");
  assert.equal(checkIn.status, 201);
  assert.equal(checkIn.body.data.attendance.status, "LATE");
  assert.equal(
    Object.hasOwn(checkIn.body.data.attendance, "checkInPhotoKey"),
    false,
  );

  const token = process.env.ATTENDANCE_TEST_TOKEN;
  assert.ok(token);
  const earlyTime = new Date(eligibleInterval.endsAt.getTime() - 1).toISOString();
  const setEarlyTime = await request(app)
    .put("/api/dev/attendance-test/time")
    .set("X-Developer-Test-Token", token)
    .send({ instant: earlyTime });
  assert.equal(setEarlyTime.status, 200);
  const checkOut = await request(app)
    .post("/api/me/attendance/check-out")
    .set("Authorization", asUser())
    .field("attendanceId", checkIn.body.data.attendance.id)
    .field("latitude", "-6.2")
    .field("longitude", "106.8")
    .field("accuracy", "10")
    .attach("photo", photo, "synthetic.png");
  assert.equal(checkOut.status, 422);
  assert.equal(checkOut.body.code, "EARLY_CHECK_OUT");

  const setEndTime = await request(app)
    .put("/api/dev/attendance-test/time")
    .set("X-Developer-Test-Token", token)
    .send({ instant: eligibleInterval.endsAt.toISOString() });
  assert.equal(setEndTime.status, 200);
  const completedCheckOut = await request(app)
    .post("/api/me/attendance/check-out")
    .set("Authorization", asUser())
    .field("attendanceId", checkIn.body.data.attendance.id)
    .field("latitude", "-6.2")
    .field("longitude", "106.8")
    .field("accuracy", "10")
    .attach("photo", photo, "synthetic.png");
  await request(app)
    .delete("/api/dev/attendance-test/time")
    .set("X-Developer-Test-Token", token);
  assert.equal(completedCheckOut.status, 200);
  assert.ok(completedCheckOut.body.data.attendance.checkOutAt);
  assert.equal(
    attendanceStorageRequests.filter((method) => method === "PUT").length,
    2,
  );
});

test("developer time control is isolated and the API and manual worker share its clock", async () => {
  const token = process.env.ATTENDANCE_TEST_TOKEN;
  assert.ok(token);
  const unauthenticated = await request(app).get(
    "/api/dev/attendance-test",
  );
  assert.equal(unauthenticated.status, 401);
  const employeeCredential = await request(app)
    .get("/api/dev/attendance-test")
    .set("Authorization", asUser());
  assert.equal(employeeCredential.status, 401);
  const developerStatus = await request(app)
    .get("/api/dev/attendance-test")
    .set("X-Developer-Test-Token", token);
  assert.equal(developerStatus.status, 200);
  assert.equal(developerStatus.body.data.environment, "development");
  assert.equal(Object.hasOwn(developerStatus.body.data, "token"), false);

  const testDate = fixtureNow.toPlainDate().add({ days: 1 }).toString();
  const testInterval = buildInterval(testDate, "22:00", "22:30", timezone);
  const testAssignment = await prisma.shiftAssignment.create({
    data: {
      organizationId,
      employeeId,
      shiftId: attendanceShiftId,
      workDate: new Date(`${testDate}T00:00:00.000Z`),
      startTime: "22:00",
      endTime: "22:30",
      timezone,
      startsAt: testInterval.startsAt,
      endsAt: testInterval.endsAt,
      status: "PUBLISHED",
      notes: "ATTENDAY_ATTENDANCE_TEST_FIXTURE",
    },
    select: { id: true },
  });
  const lateBoundary = new Date(
    testInterval.startsAt.getTime() + 60 * 60_000,
  ).toISOString();
  const simulationTime = new Date(
    testInterval.startsAt.getTime() + 61 * 60_000,
  ).toISOString();
  try {
    const setTime = await request(app)
      .put("/api/dev/attendance-test/time")
      .set("X-Developer-Test-Token", token)
      .send({ instant: lateBoundary });
    assert.equal(setTime.status, 200);
    assert.equal(setTime.body.data.currentTime, lateBoundary);
    assert.equal(setTime.body.data.simulated, true);

    const advance = await request(app)
      .post("/api/dev/attendance-test/advance")
      .set("X-Developer-Test-Token", token)
      .send({ seconds: 60 });
    assert.equal(advance.status, 200);
    assert.equal(advance.body.data.currentTime, simulationTime);

    const employeeStatus = await request(app)
      .get("/api/me/attendance/status")
      .set("Authorization", asUser());
    assert.equal(employeeStatus.status, 200);
    const eligible = employeeStatus.body.data.assignments.find(
      (item: { assignmentId: string }) =>
        item.assignmentId === testAssignment.id,
    );
    assert.equal(eligible.state, "ABSENT");

    const worker = await request(app)
      .post("/api/dev/attendance-test/run-worker")
      .set("X-Developer-Test-Token", token);
    assert.equal(worker.status, 200);
    assert.equal(worker.body.data.lockAcquired, true);
    assert.ok(worker.body.data.summary.absentCreated >= 1);
    assert.equal(
      (
        await prisma.attendance.findUnique({
          where: { assignmentId: testAssignment.id },
          select: { status: true },
        })
      )?.status,
      "ABSENT",
    );
    const completed = await prisma.attendance.findUniqueOrThrow({
      where: { assignmentId: eligibleAssignmentId },
      select: { status: true, checkOutAt: true },
    });
    assert.equal(completed.status, "LATE");
    assert.ok(completed.checkOutAt);

    const reset = await request(app)
      .delete("/api/dev/attendance-test/time")
      .set("X-Developer-Test-Token", token);
    assert.equal(reset.status, 200);
    assert.equal(reset.body.data.simulated, false);
    assert.equal(reset.body.data.simulatedTime, null);
  } finally {
    await request(app)
      .delete("/api/dev/attendance-test/time")
      .set("X-Developer-Test-Token", token);
  }
});
