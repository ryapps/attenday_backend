import {
  EmployeeStatus,
  OrganizationRole,
  Prisma,
} from "../../generated/prisma/client.js";
import prisma from "../../lib/prisma.js";
import type { AttendanceHistoryQuery } from "./attendance.validation.js";
import { dateToUtc } from "../schedule/schedule.validation.js";

export interface EmployeeScope {
  employeeId: string;
  organizationId: string;
}

const attendanceSelect = {
  id: true,
  organizationId: true,
  employeeId: true,
  assignmentId: true,
  workDate: true,
  scheduledStartsAt: true,
  scheduledEndsAt: true,
  checkInAt: true,
  checkOutAt: true,
  checkInAccuracyM: true,
  checkOutAccuracyM: true,
  checkInPhotoKey: true,
  checkOutPhotoKey: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function findActiveEmployeeScopes(
  userId: string,
  organizationIds: string[],
) {
  if (organizationIds.length === 0) {
    return [] satisfies EmployeeScope[];
  }
  const employees = await prisma.employee.findMany({
    where: {
      userId,
      organizationId: { in: organizationIds },
      status: EmployeeStatus.ACTIVE,
      organization: {
        is: {
          memberships: {
            some: { userId, role: OrganizationRole.EMPLOYEE },
          },
        },
      },
    },
    select: { id: true, organizationId: true },
  });
  return employees.map((employee) => ({
    employeeId: employee.id,
    organizationId: employee.organizationId,
  }));
}

export async function findMyAttendances(
  scopes: EmployeeScope[],
  input: AttendanceHistoryQuery,
) {
  const where: Prisma.AttendanceWhereInput = {
    OR: scopes.map((scope) => ({
      employeeId: scope.employeeId,
      organizationId: scope.organizationId,
    })),
    ...(input.status ? { status: input.status } : {}),
    ...(input.startDate || input.endDate
      ? {
          workDate: {
            ...(input.startDate
              ? { gte: new Date(`${input.startDate}T00:00:00.000Z`) }
              : {}),
            ...(input.endDate
              ? { lte: new Date(`${input.endDate}T00:00:00.000Z`) }
              : {}),
          },
        }
      : {}),
  };
  const [attendances, total] = await prisma.$transaction([
    prisma.attendance.findMany({
      where,
      orderBy: [
        { workDate: { sort: "desc", nulls: "last" } },
        { createdAt: "desc" },
        { id: "desc" },
      ],
      skip: (input.page - 1) * input.limit,
      take: input.limit,
      select: attendanceSelect,
    }),
    prisma.attendance.count({ where }),
  ]);
  return { attendances, total };
}

export function findMyAttendance(
  attendanceId: string,
  scopes: EmployeeScope[],
) {
  return prisma.attendance.findFirst({
    where: {
      id: attendanceId,
      OR: scopes.map((scope) => ({
        employeeId: scope.employeeId,
        organizationId: scope.organizationId,
      })),
    },
    select: attendanceSelect,
  });
}

export function findAssignmentsForStatus(
  scopes: EmployeeScope[],
  now: Date,
) {
  const startDate = new Date(now);
  startDate.setUTCDate(startDate.getUTCDate() - 1);
  const endDate = new Date(now);
  endDate.setUTCDate(endDate.getUTCDate() + 1);
  return prisma.shiftAssignment.findMany({
    where: {
      status: "PUBLISHED",
      OR: scopes.map((scope) => ({
        employeeId: scope.employeeId,
        organizationId: scope.organizationId,
      })),
      workDate: {
        gte: dateToUtc(startDate.toISOString().slice(0, 10)),
        lte: dateToUtc(endDate.toISOString().slice(0, 10)),
      },
    },
    orderBy: [{ workDate: "asc" }, { startsAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      workDate: true,
      startTime: true,
      endTime: true,
      timezone: true,
      startsAt: true,
      endsAt: true,
      attendance: {
        select: { checkInAt: true, checkOutAt: true },
      },
    },
  });
}

export async function findOwnedAssignment(
  assignmentId: string,
  scopes: EmployeeScope[],
) {
  return prisma.shiftAssignment.findFirst({
    where: {
      id: assignmentId,
      OR: scopes.map((scope) => ({
        employeeId: scope.employeeId,
        organizationId: scope.organizationId,
      })),
    },
    select: {
      id: true,
      organizationId: true,
      employeeId: true,
      workDate: true,
      startTime: true,
      endTime: true,
      timezone: true,
      startsAt: true,
      endsAt: true,
      status: true,
      organization: {
        select: {
          worksiteLatitude: true,
          worksiteLongitude: true,
        },
      },
    },
  });
}

export async function createCheckIn(
  assignmentId: string,
  organizationId: string,
  employeeId: string,
  userId: string,
  data: {
    status: "PRESENT" | "LATE";
    checkInAt: Date;
    checkInLat: number;
    checkInLng: number;
    checkInAccuracyM: number;
    checkInPhotoKey: string;
    expectedWorkDate: Date;
    expectedStartTime: string;
    expectedEndTime: string;
    expectedTimezone: string;
    expectedStartsAt: Date;
    expectedEndsAt: Date;
  },
) {
  return prisma.$transaction(async (transaction) => {
    const locked = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "ShiftAssignment"
      WHERE "id" = ${assignmentId}
      FOR UPDATE
    `;
    if (locked.length === 0) return { error: "assignment" as const };

    const assignment = await transaction.shiftAssignment.findFirst({
      where: {
        id: assignmentId,
        organizationId,
        employeeId,
        status: "PUBLISHED",
        employee: { is: { status: EmployeeStatus.ACTIVE, userId } },
        organization: {
          is: {
            memberships: {
              some: { userId, role: OrganizationRole.EMPLOYEE },
            },
          },
        },
      },
      select: {
        id: true,
        workDate: true,
        startTime: true,
        endTime: true,
        timezone: true,
        startsAt: true,
        endsAt: true,
      },
    });
    if (!assignment) {
      return { error: "assignment" as const };
    }
    if (
      assignment.workDate.getTime() !== data.expectedWorkDate.getTime() ||
      assignment.startTime !== data.expectedStartTime ||
      assignment.endTime !== data.expectedEndTime ||
      assignment.timezone !== data.expectedTimezone ||
      assignment.startsAt.getTime() !== data.expectedStartsAt.getTime() ||
      assignment.endsAt.getTime() !== data.expectedEndsAt.getTime()
    ) {
      return { error: "schedule-changed" as const };
    }
    const attendance = await transaction.attendance.create({
      data: {
        assignmentId,
        organizationId,
        employeeId,
        workDate: assignment.workDate,
        scheduledStartsAt: assignment.startsAt,
        scheduledEndsAt: assignment.endsAt,
        checkInAt: data.checkInAt,
        checkInLat: data.checkInLat,
        checkInLng: data.checkInLng,
        checkInAccuracyM: data.checkInAccuracyM,
        checkInPhotoKey: data.checkInPhotoKey,
        status: data.status,
      },
      select: attendanceSelect,
    });
    return { attendance };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function findOwnedAttendanceForCheckOut(
  attendanceId: string,
  scopes: EmployeeScope[],
) {
  return prisma.attendance.findFirst({
    where: {
      id: attendanceId,
      OR: scopes.map((scope) => ({
        employeeId: scope.employeeId,
        organizationId: scope.organizationId,
      })),
    },
    select: {
      id: true,
      organizationId: true,
      employeeId: true,
      checkInAt: true,
      checkOutAt: true,
      workDate: true,
      scheduledStartsAt: true,
      scheduledEndsAt: true,
      assignment: {
        select: {
          workDate: true,
          startTime: true,
          endTime: true,
          timezone: true,
          startsAt: true,
          endsAt: true,
        },
      },
      organization: {
        select: {
          worksiteLatitude: true,
          worksiteLongitude: true,
        },
      },
    },
  });
}

export async function completeCheckOut(
  attendanceId: string,
  organizationId: string,
  employeeId: string,
  userId: string,
  data: {
    checkOutAt: Date;
    checkOutLat: number;
    checkOutLng: number;
    checkOutAccuracyM: number;
    checkOutPhotoKey: string;
    expectedWorkDate: Date;
    expectedStartsAt: Date;
    expectedEndsAt: Date;
    expectedStartTime: string;
    expectedEndTime: string;
    expectedTimezone: string;
  },
) {
  return prisma.$transaction(async (transaction) => {
    const attendanceReference = await transaction.attendance.findUnique({
      where: { id: attendanceId },
      select: { assignmentId: true },
    });
    if (!attendanceReference) return { error: "missing" as const };
    if (!attendanceReference.assignmentId) {
      return { error: "schedule-unverified" as const };
    }

    const assignmentLock = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "ShiftAssignment"
      WHERE "id" = ${attendanceReference.assignmentId}
      FOR UPDATE
    `;
    if (assignmentLock.length === 0) {
      return { error: "schedule-unverified" as const };
    }
    await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Attendance"
      WHERE "id" = ${attendanceId}
      FOR UPDATE
    `;

    const current = await transaction.attendance.findFirst({
      where: {
        id: attendanceId,
        organizationId,
        employeeId,
        employee: {
          is: { userId, status: EmployeeStatus.ACTIVE },
        },
        organization: {
          is: {
            memberships: {
              some: { userId, role: OrganizationRole.EMPLOYEE },
            },
          },
        },
      },
      select: {
        checkInAt: true,
        checkOutAt: true,
        workDate: true,
        scheduledStartsAt: true,
        scheduledEndsAt: true,
        assignment: {
          select: {
            workDate: true,
            startTime: true,
            endTime: true,
            timezone: true,
            startsAt: true,
            endsAt: true,
          },
        },
      },
    });
    if (!current) return { error: "missing" as const };
    if (!current.checkInAt) return { error: "check-in" as const };
    if (current.checkOutAt) return { error: "completed" as const };
    if (!current.scheduledEndsAt) return { error: "schedule" as const };
    const assignment = current.assignment;
    if (
      !assignment ||
      assignment.workDate.getTime() !== data.expectedWorkDate.getTime() ||
      assignment.startTime !== data.expectedStartTime ||
      assignment.endTime !== data.expectedEndTime ||
      assignment.timezone !== data.expectedTimezone ||
      assignment.startsAt.getTime() !== data.expectedStartsAt.getTime() ||
      assignment.endsAt.getTime() !== data.expectedEndsAt.getTime() ||
      current.workDate?.getTime() !== data.expectedWorkDate.getTime() ||
      current.scheduledStartsAt?.getTime() !== data.expectedStartsAt.getTime() ||
      current.scheduledEndsAt.getTime() !== data.expectedEndsAt.getTime()
    ) {
      return { error: "schedule-unverified" as const };
    }
    if (data.checkOutAt.getTime() < current.scheduledEndsAt.getTime()) {
      return { error: "early" as const };
    }
    const updated = await transaction.attendance.updateMany({
      where: {
        id: attendanceId,
        organizationId,
        employeeId,
        checkOutAt: null,
      },
      data: {
        checkOutAt: data.checkOutAt,
        checkOutLat: data.checkOutLat,
        checkOutLng: data.checkOutLng,
        checkOutAccuracyM: data.checkOutAccuracyM,
        checkOutPhotoKey: data.checkOutPhotoKey,
      },
    });
    if (updated.count !== 1) return { error: "completed" as const };
    const attendance = await transaction.attendance.findUniqueOrThrow({
      where: { id: attendanceId },
      select: attendanceSelect,
    });
    return { attendance };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export function isUniqueConstraintError(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export function isTransactionConflictError(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  );
}

