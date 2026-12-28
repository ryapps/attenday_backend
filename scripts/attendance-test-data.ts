import "dotenv/config";
import argon2 from "argon2";
import { Temporal } from "@js-temporal/polyfill";
import prisma from "../src/lib/prisma.js";
import { env } from "../src/config/env.js";
import {
  attendanceTestAssignmentMarker,
  resetAttendanceTestRecords,
} from "../src/modules/attendance/attendance-test-data.js";
import { buildInterval } from "../src/modules/schedule/schedule.time.js";

const organizationName = "ATTENDAY_ATTENDANCE_TEST_ORGANIZATION";
const employeeEmail = "attendance-test@example.test";
const employeeCode = "ATTENDAY_ATTENDANCE_TEST_EMPLOYEE";
const shiftName = "ATTENDAY_ATTENDANCE_TEST_SHIFT";

function assertIsolatedDatabase() {
  if (env.APP_ENV === "production") {
    throw new Error("Attendance test data is unavailable in production.");
  }
  const databaseName = decodeURIComponent(
    new URL(env.DATABASE_URL).pathname.slice(1),
  );
  if (!/(^|[_-])test($|[_-])/i.test(databaseName)) {
    throw new Error(
      "Attendance test data requires a dedicated database name containing a test suffix.",
    );
  }
}

function getWorkDate() {
  const value =
    process.env.ATTENDANCE_TEST_WORK_DATE ??
    Temporal.Now.plainDateISO("Asia/Jakarta").toString();
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError();
    return Temporal.PlainDate.from(value).toString();
  } catch {
    throw new Error("ATTENDANCE_TEST_WORK_DATE must use YYYY-MM-DD.");
  }
}

async function findDedicatedIdentities() {
  const [organizations, user] = await Promise.all([
    prisma.organization.findMany({
      where: { name: organizationName },
      select: { id: true },
    }),
    prisma.user.findUnique({
      where: { email: employeeEmail },
      select: { id: true },
    }),
  ]);
  if (organizations.length > 1) {
    throw new Error("Multiple dedicated attendance test organizations found.");
  }
  if (organizations.length === 0 && !user) return null;
  if (organizations.length !== 1 || !user) {
    throw new Error("Attendance test identities are incomplete; refusing changes.");
  }

  const employee = await prisma.employee.findFirst({
    where: {
      organizationId: organizations[0].id,
      userId: user.id,
      employeeCode,
    },
    select: { id: true },
  });
  if (!employee) {
    throw new Error("Dedicated attendance test employee was not found.");
  }
  return { organizationId: organizations[0].id, employeeId: employee.id };
}

async function create() {
  const password = process.env.ATTENDANCE_TEST_EMPLOYEE_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error(
      "Set ATTENDANCE_TEST_EMPLOYEE_PASSWORD to a password of at least 12 characters.",
    );
  }

  const identities = await prisma.$transaction(async (transaction) => {
    const organizations = await transaction.organization.findMany({
      where: { name: organizationName },
      select: { id: true },
    });
    const existingUser = await transaction.user.findUnique({
      where: { email: employeeEmail },
      select: { id: true },
    });
    if (organizations.length > 1) {
      throw new Error("Multiple dedicated attendance test organizations found.");
    }

    let organizationId: string;
    let userId: string;
    let employeeId: string;
    if (organizations.length === 0 && !existingUser) {
      const organization = await transaction.organization.create({
        data: {
          name: organizationName,
          timezone: "Asia/Jakarta",
          worksiteLatitude: -6.2,
          worksiteLongitude: 106.8,
        },
        select: { id: true },
      });
      const user = await transaction.user.create({
        data: {
          name: "Attenday Attendance Test Employee",
          email: employeeEmail,
          passwordHash: await argon2.hash(password),
        },
        select: { id: true },
      });
      const employee = await transaction.employee.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          employeeCode,
          fullName: "Attenday Attendance Test Employee",
        },
        select: { id: true },
      });
      await transaction.organizationMembership.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          role: "EMPLOYEE",
        },
      });
      organizationId = organization.id;
      userId = user.id;
      employeeId = employee.id;
    } else {
      if (organizations.length !== 1 || !existingUser) {
        throw new Error(
          "Attendance test identities are incomplete; refusing changes.",
        );
      }
      const employee = await transaction.employee.findFirst({
        where: {
          organizationId: organizations[0].id,
          userId: existingUser.id,
          employeeCode,
        },
        select: { id: true },
      });
      const membership = await transaction.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId: organizations[0].id,
            userId: existingUser.id,
          },
        },
        select: { role: true },
      });
      if (!employee || membership?.role !== "EMPLOYEE") {
        throw new Error(
          "Existing attendance test identities do not match the dedicated fixture.",
        );
      }
      organizationId = organizations[0].id;
      userId = existingUser.id;
      employeeId = employee.id;
    }

    const shift = await transaction.shift.findFirst({
      where: { organizationId, name: shiftName },
      select: { id: true },
    });
    const shiftId =
      shift?.id ??
      (
        await transaction.shift.create({
          data: {
            organizationId,
            name: shiftName,
            startTime: "08:00",
            endTime: "16:00",
            capacity: 1,
          },
          select: { id: true },
        })
      ).id;

    const workDate = getWorkDate();
    const interval = buildInterval(
      workDate,
      "08:00",
      "16:00",
      "Asia/Jakarta",
    );
    const existingAssignment = await transaction.shiftAssignment.findFirst({
      where: {
        organizationId,
        employeeId,
        workDate: new Date(`${workDate}T00:00:00.000Z`),
        notes: attendanceTestAssignmentMarker,
      },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        timezone: true,
        startsAt: true,
        endsAt: true,
        status: true,
      },
    });
    if (
      existingAssignment &&
      (existingAssignment.startTime !== "08:00" ||
        existingAssignment.endTime !== "16:00" ||
        existingAssignment.timezone !== "Asia/Jakarta" ||
        existingAssignment.startsAt.getTime() !== interval.startsAt.getTime() ||
        existingAssignment.endsAt.getTime() !== interval.endsAt.getTime() ||
        existingAssignment.status !== "PUBLISHED")
    ) {
      throw new Error(
        "Existing marked test assignment does not match the fixture; refusing to modify it.",
      );
    }
    const assignment =
      existingAssignment ??
      (await transaction.shiftAssignment.create({
        data: {
          organizationId,
          employeeId,
          shiftId,
          workDate: new Date(`${workDate}T00:00:00.000Z`),
          startTime: "08:00",
          endTime: "16:00",
          timezone: "Asia/Jakarta",
          startsAt: interval.startsAt,
          endsAt: interval.endsAt,
          status: "PUBLISHED",
          notes: attendanceTestAssignmentMarker,
        },
        select: { id: true },
      }));

    return {
      organizationId,
      employeeId,
      userId,
      assignmentId: assignment.id,
      startsAt: interval.startsAt.toISOString(),
      endsAt: interval.endsAt.toISOString(),
      workDate,
    };
  });

  console.info(
    JSON.stringify({
      event: "attendance_test_data_ready",
      employeeEmail,
      ...identities,
    }),
  );
}

async function reset() {
  const identities = await findDedicatedIdentities();
  if (!identities) {
    console.info(JSON.stringify({ event: "attendance_test_data_reset", deleted: 0 }));
    return;
  }
  const deleted = await resetAttendanceTestRecords(
    identities.organizationId,
    identities.employeeId,
  );
  console.info(JSON.stringify({ event: "attendance_test_data_reset", deleted }));
}

async function main() {
  assertIsolatedDatabase();
  const action = process.argv[2];
  if (action === "create") {
    await create();
  } else if (action === "reset") {
    await reset();
  } else {
    throw new Error(
      "Usage: npm run attendance:test-data -- <create|reset>",
    );
  }
}

main()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : "Attendance test data failed.",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
