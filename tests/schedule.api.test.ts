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
const coworkerOneId = randomUUID();
const coworkerTwoId = randomUUID();
const coworkerOtherShiftId = randomUUID();
const coworkerDraftId = randomUUID();
const coworkerCancelledId = randomUUID();
const organizationId = randomUUID();
const otherOrganizationId = randomUUID();
const ownerToken = randomBytes(32).toString("base64url");
const employeeToken = randomBytes(32).toString("base64url");
const otherOwnerToken = randomBytes(32).toString("base64url");
const employeeUserId = randomUUID();
const coworkerUserId = randomUUID();
const otherOwnerId = randomUUID();
const otherOrganizationEmployeeId = randomUUID();
const employeeSecondOrganizationId = randomUUID();
const shiftMorningId = randomUUID();
const shiftAfternoonId = randomUUID();
const shiftBoundaryId = randomUUID();
const shiftOvernightId = randomUUID();
const shiftNextDayId = randomUUID();
const inactiveShiftId = randomUUID();
const otherOrganizationShiftId = randomUUID();
const coworkerShiftId = randomUUID();
const coworkerOtherShiftTemplateId = randomUUID();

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
        id: coworkerUserId,
        name: "Coworker Profile Name",
        email: `${coworkerUserId}@example.test`,
        passwordHash: "not-used",
        photoProfile: "https://example.test/coworker.jpg",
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
      { organizationId: otherOrganizationId, userId: employeeUserId, role: "EMPLOYEE" },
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
        id: coworkerOneId,
        organizationId,
        userId: coworkerUserId,
        employeeCode: "SCHEDULE-COWORKER-ONE",
        fullName: "Coworker One",
        position: "Barista",
      },
      {
        id: coworkerTwoId,
        organizationId,
        employeeCode: "SCHEDULE-COWORKER-TWO",
        fullName: "Coworker Two",
      },
      {
        id: coworkerOtherShiftId,
        organizationId,
        employeeCode: "SCHEDULE-COWORKER-OTHER-SHIFT",
        fullName: "Other Shift Employee",
        position: "Kasir",
      },
      {
        id: coworkerDraftId,
        organizationId,
        employeeCode: "SCHEDULE-COWORKER-DRAFT",
        fullName: "Draft Employee",
      },
      {
        id: coworkerCancelledId,
        organizationId,
        employeeCode: "SCHEDULE-COWORKER-CANCELLED",
        fullName: "Cancelled Employee",
      },
      {
        id: otherOrganizationEmployeeId,
        organizationId: otherOrganizationId,
        userId: otherOwnerId,
        employeeCode: "OTHER-EMPLOYEE",
        fullName: "Other Employee",
      },
      {
        id: employeeSecondOrganizationId,
        organizationId: otherOrganizationId,
        userId: employeeUserId,
        employeeCode: "SCHEDULE-EMPLOYEE-SECOND-ORG",
        fullName: "Schedule Employee Second Organization",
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
      { id: otherOrganizationShiftId, organizationId: otherOrganizationId, name: "Other organization", startTime: "09:00", endTime: "17:00" },
      { id: coworkerShiftId, organizationId, name: "Coworker test", startTime: "09:00", endTime: "17:00", capacity: 12 },
      { id: coworkerOtherShiftTemplateId, organizationId, name: "Other coworker test", startTime: "09:00", endTime: "17:00", capacity: 4 },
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
    where: { userId: { in: [ownerId, employeeUserId, coworkerUserId, otherOwnerId] } },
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
    where: { id: { in: [ownerId, employeeUserId, coworkerUserId, otherOwnerId] } },
  });
  await prisma.$disconnect();
});

test("schedule management enforces ownership, snapshots, overlap, bulk atomicity, and my schedule access", async () => {
  assert.deepEqual(buildInterval("2026-11-20", "20:00", "04:00", "Asia/Jakarta"), {
    startsAt: new Date("2026-11-20T13:00:00.000Z"),
    endsAt: new Date("2026-11-20T21:00:00.000Z"),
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
  assert.equal(created.body.data.schedule.timezone, "Asia/Jakarta");
  assert.equal(created.body.data.schedule.startsAt, "2026-11-20T01:00:00.000Z");
  assert.equal(created.body.data.schedule.endsAt, "2026-11-20T09:00:00.000Z");
  assert.equal(created.body.data.schedule.employee.position, "Kasir");
  assert.equal(created.body.data.schedule.status, "PUBLISHED");
  assert.equal(created.body.data.schedule.notes, "Bawa kunci toko");

  const createdDetail = await request(app)
    .get(`/api/me/schedules/${created.body.data.schedule.id}`)
    .set("Authorization", bearer(employeeToken));
  assert.equal(createdDetail.status, 200);
  assert.equal(createdDetail.body.data.schedule.id, created.body.data.schedule.id);
  assert.deepEqual(createdDetail.body.data.schedule.coworkers, []);

  const timezoneChanged = await request(app)
    .patch(`/api/organizations/${organizationId}`)
    .set("Authorization", bearer(ownerToken))
    .send({ timezone: "Asia/Makassar" });
  assert.equal(timezoneChanged.status, 200);
  const newTimezoneAssignment = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({
      employeeId: otherEmployeeId,
      shiftId: shiftMorningId,
      workDate: "2026-12-03",
    });
  assert.equal(newTimezoneAssignment.status, 201);
  assert.equal(
    newTimezoneAssignment.body.data.schedule.startsAt,
    "2026-12-03T00:00:00.000Z",
  );
  assert.equal(
    newTimezoneAssignment.body.data.schedule.timezone,
    "Asia/Makassar",
  );
  const originalTimezoneAssignment = await request(app)
    .get(`/api/me/schedules/${created.body.data.schedule.id}`)
    .set("Authorization", bearer(employeeToken));
  assert.equal(originalTimezoneAssignment.status, 200);
  assert.equal(
    originalTimezoneAssignment.body.data.schedule.startsAt,
    "2026-11-20T01:00:00.000Z",
  );
  assert.equal(
    originalTimezoneAssignment.body.data.schedule.timezone,
    "Asia/Jakarta",
  );
  const timezoneRestored = await request(app)
    .patch(`/api/organizations/${organizationId}`)
    .set("Authorization", bearer(ownerToken))
    .send({ timezone: "Asia/Jakarta" });
  assert.equal(timezoneRestored.status, 200);

  const createCoworkerAssignment = (
    assignedEmployeeId: string,
    shiftId: string,
    workDate: string,
    status = "PUBLISHED",
  ) => request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(ownerToken))
    .send({ employeeId: assignedEmployeeId, shiftId, workDate, status });

  const teamDate = "2026-11-30";
  const teamAssignment = await createCoworkerAssignment(
    employeeId,
    coworkerShiftId,
    teamDate,
  );
  const coworkerOne = await createCoworkerAssignment(
    coworkerOneId,
    coworkerShiftId,
    teamDate,
  );
  const coworkerTwo = await createCoworkerAssignment(
    coworkerTwoId,
    coworkerShiftId,
    teamDate,
  );
  const coworkerDifferentDate = await createCoworkerAssignment(
    coworkerOneId,
    coworkerShiftId,
    "2026-12-01",
  );
  const coworkerDifferentShift = await createCoworkerAssignment(
    coworkerOtherShiftId,
    coworkerOtherShiftTemplateId,
    teamDate,
  );
  const coworkerDraft = await createCoworkerAssignment(
    coworkerDraftId,
    coworkerShiftId,
    teamDate,
    "DRAFT",
  );
  const coworkerCancelled = await createCoworkerAssignment(
    coworkerCancelledId,
    coworkerShiftId,
    teamDate,
    "CANCELLED",
  );
  for (const assignment of [
    teamAssignment,
    coworkerOne,
    coworkerTwo,
    coworkerDifferentDate,
    coworkerDifferentShift,
    coworkerDraft,
    coworkerCancelled,
  ]) {
    assert.equal(assignment.status, 201);
  }

  // Insert inconsistent tenant combinations to prove the coworker query keeps
  // the organization and assigned employee boundaries independently scoped.
  const foreignOrganizationAssignment = await prisma.shiftAssignment.create({
    data: {
      organizationId: otherOrganizationId,
      employeeId: otherOrganizationEmployeeId,
      shiftId: coworkerShiftId,
      workDate: new Date(`${teamDate}T00:00:00.000Z`),
      startsAt: new Date(`${teamDate}T09:00:00.000Z`),
      endsAt: new Date(`${teamDate}T17:00:00.000Z`),
      status: "PUBLISHED",
    },
    select: { id: true },
  });
  const duplicateCurrentEmployeeAssignment =
    await prisma.shiftAssignment.create({
      data: {
        organizationId,
        employeeId,
        shiftId: coworkerShiftId,
        workDate: new Date(`${teamDate}T00:00:00.000Z`),
        startsAt: new Date(`${teamDate}T18:00:00.000Z`),
        endsAt: new Date(`${teamDate}T19:00:00.000Z`),
        status: "PUBLISHED",
      },
      select: { id: true },
    });

  const teamDetail = await request(app)
    .get(`/api/me/schedules/${teamAssignment.body.data.schedule.id}`)
    .set("Authorization", bearer(employeeToken));
  assert.equal(teamDetail.status, 200);
  assert.equal(teamDetail.body.data.schedule.id, teamAssignment.body.data.schedule.id);
  assert.deepEqual(
    teamDetail.body.data.schedule.coworkers.map(
      (coworker: { employee: { name: string } }) => coworker.employee.name,
    ).sort(),
    ["Coworker Profile Name", "Coworker Two"],
  );
  const coworkerWithProfile = teamDetail.body.data.schedule.coworkers.find(
    (coworker: { employee: { id: string } }) =>
      coworker.employee.id === coworkerOneId,
  );
  assert.deepEqual(coworkerWithProfile, {
    id: coworkerOne.body.data.schedule.id,
    employee: {
      id: coworkerOneId,
      name: "Coworker Profile Name",
      position: "Barista",
      photoProfile: "https://example.test/coworker.jpg",
    },
  });
  const coworkerWithoutOptionalProfile =
    teamDetail.body.data.schedule.coworkers.find(
      (coworker: { employee: { id: string } }) =>
        coworker.employee.id === coworkerTwoId,
    );
  assert.equal(coworkerWithoutOptionalProfile?.employee.position, null);
  assert.equal(coworkerWithoutOptionalProfile?.employee.photoProfile, null);
  for (const coworker of teamDetail.body.data.schedule.coworkers) {
    assert.equal(coworker.employee.userId, undefined);
    assert.equal(coworker.employee.email, undefined);
    assert.equal(coworker.employee.phone, undefined);
  }
  assert.ok(
    teamDetail.body.data.schedule.coworkers.every(
      (coworker: { id: string; employee: { id: string } }) =>
        coworker.id !== teamAssignment.body.data.schedule.id &&
        coworker.employee.id !== employeeId &&
        coworker.id !== foreignOrganizationAssignment.id &&
        coworker.id !== duplicateCurrentEmployeeAssignment.id &&
        coworker.id !== coworkerDifferentDate.body.data.schedule.id &&
        coworker.id !== coworkerDifferentShift.body.data.schedule.id &&
        coworker.id !== coworkerDraft.body.data.schedule.id &&
        coworker.id !== coworkerCancelled.body.data.schedule.id,
    ),
  );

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
  const concurrentAssignments = await prisma.shiftAssignment.count({
    where: {
      organizationId,
      shiftId: shiftBoundaryId,
      workDate: new Date("2026-11-27T00:00:00.000Z"),
    },
  });
  assert.equal(concurrentAssignments, 1);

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
    .send({
      employeeId,
      shiftId: shiftOvernightId,
      workDate: "2026-11-20",
      status: "PUBLISHED",
    });
  assert.equal(overnight.status, 201);
  await prisma.shift.update({
    where: { id: shiftOvernightId },
    data: { startTime: "21:00", endTime: "05:00" },
  });
  const overnightDetail = await request(app)
    .get(`/api/me/schedules/${overnight.body.data.schedule.id}`)
    .set("Authorization", bearer(employeeToken));
  assert.equal(overnightDetail.status, 200);
  assert.equal(overnightDetail.body.data.schedule.startTime, "20:00");
  assert.equal(overnightDetail.body.data.schedule.endTime, "04:00");
  assert.equal(
    overnightDetail.body.data.schedule.endsAt,
    "2026-11-20T21:00:00.000Z",
  );
  await prisma.shift.update({
    where: { id: shiftOvernightId },
    data: { startTime: "20:00", endTime: "04:00" },
  });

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
  assert.deepEqual(
    mySchedules.body.data.schedules.map(
      (schedule: { workDate: string }) => schedule.workDate,
    ),
    ["2026-11-20", "2026-11-20", "2026-11-23"],
  );

  const otherMembershipAssignment = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(otherOwnerToken))
    .send({
      employeeId: employeeSecondOrganizationId,
      shiftId: otherOrganizationShiftId,
      workDate: "2026-11-22",
    });
  assert.equal(otherMembershipAssignment.status, 201);
  const unrelatedTenantAssignment = await request(app)
    .post("/api/schedules")
    .set("Authorization", bearer(otherOwnerToken))
    .send({
      employeeId: otherOrganizationEmployeeId,
      shiftId: otherOrganizationShiftId,
      workDate: "2026-11-29",
    });
  assert.equal(unrelatedTenantAssignment.status, 201);
  const multipleMemberships = await request(app)
    .get("/api/me/schedules?startDate=2026-11-20&endDate=2026-11-23")
    .set("Authorization", bearer(employeeToken));
  assert.equal(multipleMemberships.status, 200);
  assert.deepEqual(
    multipleMemberships.body.data.schedules.map(
      (schedule: { workDate: string }) => schedule.workDate,
    ),
    ["2026-11-20", "2026-11-20", "2026-11-22", "2026-11-23"],
  );
  assert.ok(
    multipleMemberships.body.data.schedules.every(
      (schedule: { employeeId: string }) =>
        new Set<string>([employeeId, employeeSecondOrganizationId]).has(
          schedule.employeeId,
        ),
    ),
  );

  const emptyRange = await request(app)
    .get("/api/me/schedules?startDate=2027-01-01&endDate=2027-01-02")
    .set("Authorization", bearer(employeeToken));
  assert.equal(emptyRange.status, 200);
  assert.deepEqual(emptyRange.body.data.schedules, []);

  const invalidDateRange = await request(app)
    .get("/api/me/schedules?startDate=2026-02-30&endDate=2026-03-01")
    .set("Authorization", bearer(employeeToken));
  assert.equal(invalidDateRange.status, 400);
  const reversedDateRange = await request(app)
    .get("/api/me/schedules?startDate=2026-11-24&endDate=2026-11-23")
    .set("Authorization", bearer(employeeToken));
  assert.equal(reversedDateRange.status, 400);
  const unauthorizedList = await request(app).get(
    "/api/me/schedules?startDate=2026-11-20&endDate=2026-11-23",
  );
  assert.equal(unauthorizedList.status, 401);
  const identityOverride = await request(app)
    .get(
      `/api/me/schedules?startDate=2026-11-20&endDate=2026-11-23&employeeId=${otherEmployeeId}`,
    )
    .set("Authorization", bearer(employeeToken));
  assert.equal(identityOverride.status, 400);

  const anotherEmployeesSchedule = await request(app)
    .get(`/api/me/schedules/${bulk.body.data.schedules[1].id}`)
    .set("Authorization", bearer(employeeToken));
  assert.equal(anotherEmployeesSchedule.status, 404);
  const missingSchedule = await request(app)
    .get(`/api/me/schedules/${randomUUID()}`)
    .set("Authorization", bearer(employeeToken));
  assert.equal(missingSchedule.status, 404);
  const otherOrganizationSchedule = await request(app)
    .get(
      `/api/me/schedules/${unrelatedTenantAssignment.body.data.schedule.id}`,
    )
    .set("Authorization", bearer(employeeToken));
  assert.equal(otherOrganizationSchedule.status, 404);

  const ownerMySchedule = await request(app)
    .get("/api/me/schedules?startDate=2026-11-20&endDate=2026-11-23")
    .set("Authorization", bearer(ownerToken));
  assert.equal(ownerMySchedule.status, 403);

  const crossOrganization = await request(app)
    .get(`/api/schedules/${created.body.data.schedule.id}`)
    .set("Authorization", bearer(otherOwnerToken));
  assert.equal(crossOrganization.status, 404);
});
