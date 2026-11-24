import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import prisma from "../src/lib/prisma.js";
import { buildInterval } from "../src/modules/schedule/schedule.validation.js";

const ownerId = randomUUID();
const employeeId = randomUUID();
const otherEmployeeId = randomUUID();
const organizationId = randomUUID();
const otherOrganizationId = randomUUID();
const ownerToken = randomBytes(32).toString("base64url");
const employeeToken = randomBytes(32).toString("base64url");
const otherOwnerToken = randomBytes(32).toString("base64url");
const employeeUserId = randomUUID();
const otherOwnerId = randomUUID();
const otherOrganizationEmployeeId = randomUUID();
const shiftMorningId = randomUUID();
const shiftAfternoonId = randomUUID();
const shiftBoundaryId = randomUUID();
const shiftOvernightId = randomUUID();
const shiftNextDayId = randomUUID();
const inactiveShiftId = randomUUID();

function bearer(token: string) {
  return `Bearer ${token}`;
}

before(async () => {
  await prisma.$connect();
  await prisma.user.createMany({
    data: [
      {
        id: ownerId,
        name: "Schedule Owner",
        email: `${ownerId}@example.test`,
        passwordHash: "not-used",
      },
      {
        id: employeeUserId,
        name: "Schedule Employee",
        email: `${employeeUserId}@example.test`,
        passwordHash: "not-used",
      },
      {
        id: otherOwnerId,
        name: "Other Owner",
        email: `${otherOwnerId}@example.test`,
        passwordHash: "not-used",
      },
    ],
  });
  await prisma.organization.createMany({
    data: [
      { id: organizationId, name: "Schedule Organization" },
      { id: otherOrganizationId, name: "Other Organization" },
    ],
  });
  await prisma.organizationMembership.createMany({
    data: [
      { organizationId, userId: ownerId, role: "OWNER" },
      { organizationId, userId: employeeUserId, role: "EMPLOYEE" },
      { organizationId: otherOrganizationId, userId: otherOwnerId, role: "OWNER" },
    ],
  });
  await prisma.employee.createMany({
    data: [
      {
        id: employeeId,
        organizationId,
        userId: employeeUserId,
        employeeCode: "SCHEDULE-EMPLOYEE",
        fullName: "Schedule Employee",
        position: "Kasir",
      },
      {
        id: otherEmployeeId,
        organizationId,
        userId: ownerId,
        employeeCode: "SCHEDULE-OWNER",
        fullName: "Schedule Owner",
      },
      {
        id: otherOrganizationEmployeeId,
        organizationId: otherOrganizationId,
        userId: otherOwnerId,
        employeeCode: "OTHER-EMPLOYEE",
        fullName: "Other Employee",
      },
    ],
  });
  await prisma.shift.createMany({
    data: [
      { id: shiftMorningId, organizationId, name: "Morning", startTime: "08:00", endTime: "16:00", capacity: 2 },
      { id: shiftAfternoonId, organizationId, name: "Afternoon", startTime: "14:00", endTime: "22:00" },
      { id: shiftBoundaryId, organizationId, name: "Boundary", startTime: "16:00", endTime: "20:00" },
      { id: shiftOvernightId, organizationId, name: "Overnight", startTime: "20:00", endTime: "04:00" },
      { id: shiftNextDayId, organizationId, name: "Next day", startTime: "02:00", endTime: "08:00" },
      { id: inactiveShiftId, organizationId, name: "Inactive", startTime: "10:00", endTime: "12:00", isActive: false },
    ],
  });
  await prisma.authSession.createMany({
    data: [
      {
        userId: ownerId,
        tokenHash: createHash("sha256").update(ownerToken).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
      {
        userId: employeeUserId,
        tokenHash: createHash("sha256").update(employeeToken).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
      {
        userId: otherOwnerId,
        tokenHash: createHash("sha256").update(otherOwnerToken).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
    ],
  });
});

after(async () => {
  await prisma.shiftAssignment.deleteMany({
    where: { organizationId: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.authSession.deleteMany({
    where: { userId: { in: [ownerId, employeeUserId, otherOwnerId] } },
  });
  await prisma.employee.deleteMany({
    where: { organizationId: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.organizationMembership.deleteMany({
    where: { organizationId: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.shift.deleteMany({
    where: { organizationId: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.organization.deleteMany({
    where: { id: { in: [organizationId, otherOrganizationId] } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: [ownerId, employeeUserId, otherOwnerId] } },
  });
  await prisma.$disconnect();
});

test("schedule management enforces ownership, snapshots, overlap, bulk atomicity, and my schedule access", async () => {
  assert.deepEqual(buildInterval("2026-11-20", "20:00", "04:00"), {
    startsAt: new Date("2026-11-20T20:00:00.000Z"),
    endsAt: new Date("2026-11-21T04:00:00.000Z"),
  });

  assert.equal((await request(app).get("/api/schedules")).status, 401);

  const created = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({
      employeeId,
      shiftId: shiftMorningId,
      workDate: "2026-11-20",
      status: "PUBLISHED",
      notes: "Bawa kunci toko",
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.schedule.startTime, "08:00");
  assert.equal(created.body.data.schedule.endTime, "16:00");
  assert.equal(created.body.data.schedule.employee.position, "Kasir");
  assert.equal(created.body.data.schedule.status, "PUBLISHED");
  assert.equal(created.body.data.schedule.notes, "Bawa kunci toko");

  const capacityCreated = await request(app)
    .post(`/api/organizations/${organizationId}/shifts`)
    .set("Authorization", bearer(ownerToken))
    .send({
      name: "Capacity test",
      startTime: "09:00",
      endTime: "17:00",
      capacity: 3,
    });
  assert.equal(capacityCreated.status, 201);
  assert.equal(capacityCreated.body.data.shift.capacity, 3);
  const capacityUpdated = await request(app)
    .patch(`/api/organizations/${organizationId}/shifts/${capacityCreated.body.data.shift.id}`)
    .set("Authorization", bearer(ownerToken))
    .send({ capacity: 2 });
  assert.equal(capacityUpdated.status, 200);
  assert.equal(capacityUpdated.body.data.shift.capacity, 2);

  const capacityBulk = await request(app)
    .post("/api/schedules/bulk")
    .set("Authorization", bearer(ownerToken))
    .send({
      employeeIds: [employeeId, otherEmployeeId],
      shiftId: capacityCreated.body.data.shift.id,
      workDate: "2026-11-25",
      notes: "Persiapan stok",
    });
  assert.equal(capacityBulk.status, 201);
  assert.ok(
    capacityBulk.body.data.schedules.every(
      (schedule: { notes: string | null; status: string }) =>
        schedule.notes === "Persiapan stok" && schedule.status === "DRAFT",
    ),
  );

  const fullSummary = await request(app)
    .get("/api/schedules?startDate=2026-11-25&endDate=2026-11-25")
    .set("Authorization", bearer(ownerToken));
  assert.equal(fullSummary.status, 200);
  assert.deepEqual(
    fullSummary.body.data.capacitySummaries.find(
      (summary: { shiftId: string }) =>
        summary.shiftId === capacityCreated.body.data.shift.id,
    ),
    {
      shiftId: capacityCreated.body.data.shift.id,
      workDate: "2026-11-25",
      capacity: 2,
      filled: 2,
      remaining: 0,
      isFull: true,
    },
  );

  const capacityExceeded = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({
      employeeId,
      shiftId: capacityCreated.body.data.shift.id,
      workDate: "2026-11-25",
    });
  assert.equal(capacityExceeded.status, 409);
  assert.equal(capacityExceeded.body.code, "SHIFT_CAPACITY_EXCEEDED");

  const emptySummary = await request(app)
    .get(`/api/schedules?startDate=2026-11-26&endDate=2026-11-26&shiftId=${capacityCreated.body.data.shift.id}`)
    .set("Authorization", bearer(ownerToken));
  assert.equal(emptySummary.status, 200);
  assert.deepEqual(emptySummary.body.data.capacitySummaries[0], {
    shiftId: capacityCreated.body.data.shift.id,
    workDate: "2026-11-26",
    capacity: 2,
    filled: 0,
    remaining: 2,
    isFull: false,
  });

  const capacityLowered = await request(app)
    .patch(`/api/organizations/${organizationId}/shifts/${capacityCreated.body.data.shift.id}`)
    .set("Authorization", bearer(ownerToken))
    .send({ capacity: 1 });
  assert.equal(capacityLowered.status, 409);
  assert.equal(
    capacityLowered.body.code,
    "SHIFT_CAPACITY_BELOW_EXISTING_ASSIGNMENTS",
  );

  const concurrentResults = await Promise.all([
    request(app)
      .post("/api/schedules")
      .set("Authorization", bearer(ownerToken))
      .send({
        employeeId,
        shiftId: shiftBoundaryId,
        workDate: "2026-11-27",
      }),
    request(app)
      .post("/api/schedules")
      .set("Authorization", bearer(ownerToken))
      .send({
        employeeId: otherEmployeeId,
        shiftId: shiftBoundaryId,
        workDate: "2026-11-27",
      }),
  ]);
  assert.deepEqual(
    concurrentResults.map((result) => result.status).sort(),
    [201, 409],
  );
  assert.equal(
    concurrentResults.filter(
      (result) => result.body.code === "SHIFT_CAPACITY_EXCEEDED",
    ).length,
    1,
  );

  const employeeCreate = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(employeeToken))
    .send({ employeeId, shiftId: shiftBoundaryId, workDate: "2026-11-20" });
  assert.equal(employeeCreate.status, 403);

  const overlap = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({ employeeId, shiftId: shiftAfternoonId, workDate: "2026-11-20" });
  assert.equal(overlap.status, 409);

  const boundary = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({ employeeId, shiftId: shiftBoundaryId, workDate: "2026-11-20" });
  assert.equal(boundary.status, 201);

  const overnight = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({ employeeId, shiftId: shiftOvernightId, workDate: "2026-11-20" });
  assert.equal(overnight.status, 201);

  const overnightOverlap = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({ employeeId, shiftId: shiftNextDayId, workDate: "2026-11-21" });
  assert.equal(overnightOverlap.status, 409);

  const inactive = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({ employeeId, shiftId: inactiveShiftId, workDate: "2026-11-22" });
  assert.equal(inactive.status, 409);

  const bulk = await request(app)
    .post("/api/schedules/bulk")
    .set("Authorization", bearer(ownerToken))
    .send({
      employeeIds: [employeeId, otherEmployeeId],
      shiftId: shiftMorningId,
      workDate: "2026-11-23",
    });
  assert.equal(bulk.status, 201);
  assert.equal(bulk.body.data.schedules.length, 2);

  const beforeInvalidBulk = await prisma.shiftAssignment.count();
  const invalidBulk = await request(app)
    .post("/api/schedules/bulk")
    .set("Authorization", bearer(ownerToken))
    .send({
      employeeIds: [employeeId, randomUUID()],
      shiftId: shiftMorningId,
      workDate: "2026-11-24",
    });
  assert.equal(invalidBulk.status, 404);
  assert.equal(await prisma.shiftAssignment.count(), beforeInvalidBulk);

  const group = await request(app)
    .post("/api/schedules/bulk")
    .set("Authorization", bearer(ownerToken))
    .send({
      employeeIds: [employeeId, otherEmployeeId],
      shiftId: shiftMorningId,
      workDate: "2026-11-26",
    });
  assert.equal(group.status, 201);
  assert.equal(group.body.data.schedules.length, 2);
  const groupIds = group.body.data.schedules.map(
    (schedule: { id: string }) => schedule.id,
  );

  const groupUpdated = await request(app)
    .patch("/api/schedules/bulk")
    .set("Authorization", bearer(ownerToken))
    .send({
      assignmentIds: groupIds,
      employeeIds: [employeeId, otherEmployeeId],
      shiftId: shiftMorningId,
      workDate: "2026-11-26",
      status: "PUBLISHED",
      notes: "Briefing bersama",
    });
  assert.equal(groupUpdated.status, 200);
  assert.equal(groupUpdated.body.data.schedules.length, 2);
  assert.ok(
    groupUpdated.body.data.schedules.every(
      (schedule: { status: string; notes: string }) =>
        schedule.status === "PUBLISHED" && schedule.notes === "Briefing bersama",
    ),
  );

  const reducedGroupId = groupUpdated.body.data.schedules.find(
    (schedule: { employeeId: string }) =>
      schedule.employeeId === otherEmployeeId,
  ).id;
  const reducedGroup = await request(app)
    .patch("/api/schedules/bulk")
    .set("Authorization", bearer(ownerToken))
    .send({
      assignmentIds: groupIds,
      employeeIds: [otherEmployeeId],
      shiftId: shiftMorningId,
      workDate: "2026-11-26",
      status: "PUBLISHED",
      notes: "Briefing bersama",
    });
  assert.equal(reducedGroup.status, 200);
  assert.equal(reducedGroup.body.data.schedules.length, 1);
  assert.equal(reducedGroup.body.data.schedules[0].id, reducedGroupId);

  const externalAssignment = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({
      employeeId,
      shiftId: shiftMorningId,
      workDate: "2026-11-27",
    });
  assert.equal(externalAssignment.status, 201);
  const conflictedUpdate = await request(app)
    .patch("/api/schedules/bulk")
    .set("Authorization", bearer(ownerToken))
    .send({
      assignmentIds: [reducedGroupId],
      employeeIds: [employeeId],
      shiftId: shiftAfternoonId,
      workDate: "2026-11-27",
    });
  assert.equal(conflictedUpdate.status, 409);
  const unchangedAfterConflict = await prisma.shiftAssignment.findUnique({
    where: { id: reducedGroupId },
    select: { shiftId: true, workDate: true, employeeId: true },
  });
  assert.equal(unchangedAfterConflict?.shiftId, shiftMorningId);
  assert.equal(unchangedAfterConflict?.employeeId, otherEmployeeId);
  assert.equal(
    unchangedAfterConflict?.workDate.toISOString().slice(0, 10),
    "2026-11-26",
  );

  const updated = await request(app)
    .patch(`/api/schedules/${created.body.data.schedule.id}`)
    .set("Authorization", bearer(ownerToken))
    .send({
      workDate: "2026-11-24",
      status: "DRAFT",
      notes: "Catatan diperbarui",
    });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.schedule.status, "DRAFT");
  assert.equal(updated.body.data.schedule.notes, "Catatan diperbarui");
  const deleted = await request(app)
    .delete(`/api/schedules/${created.body.data.schedule.id}`)
    .set("Authorization", bearer(ownerToken));
  assert.equal(deleted.status, 204);

  const mySchedules = await request(app)
    .get("/api/me/schedules?startDate=2026-11-20&endDate=2026-11-23")
    .set("Authorization", bearer(employeeToken));
  assert.equal(mySchedules.status, 200);
  assert.ok(mySchedules.body.data.schedules.every(
    (schedule: { employeeId: string }) => schedule.employeeId === employeeId,
  ));

  const crossOrganization = await request(app)
    .get(`/api/schedules/${created.body.data.schedule.id}`)
    .set("Authorization", bearer(otherOwnerToken));
  assert.equal(crossOrganization.status, 404);
});
